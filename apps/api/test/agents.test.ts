import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { authenticatePlanner, createAgent, getPlannerProject, submitRoadmap } from "../src/agents/service.js";
import { createApp } from "../src/app.js";
import { readAuthConfig } from "../src/auth/config.js";
import { ownerSessionCookie, signSession } from "../src/auth/session.js";
import { PrismaClient } from "../src/generated/prisma/client.js";

const databaseUrl = process.env.AUTH_TEST_DATABASE_URL;

test("project grants are revocable and owner review protects the current roadmap under contention", {
  skip: databaseUrl ? false : "Set AUTH_TEST_DATABASE_URL to a migrated test database",
}, async (t) => {
  assert.ok(databaseUrl);
  const config = readAuthConfig({
    CLIENT_ID: "agents-test", CLIENT_SECRET: "test-only", DATABASE_URL: databaseUrl,
    GITHUB_OWNER_ID: String(randomInt(100_000_000, 999_999_999)), JWT_SECRET: randomUUID(),
  });
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  const owner = await db.user.create({ data: { githubId: config.ownerGithubId, githubLogin: "agents-test" } });
  const other = await db.user.create({ data: { githubId: "2" + owner.githubId, githubLogin: "other-agents-test" } });
  const owners = { in: [owner.id, other.id] };
  t.after(async () => {
    await db.project.deleteMany({ where: { ownerId: owners } });
    await db.user.deleteMany({ where: { id: owners } });
    await db.$disconnect();
  });
  const project = await db.project.create({ data: { ownerId: owner.id, name: "Roadmap review" } });
  const foreign = await db.project.create({ data: { ownerId: other.id, name: "Other project" } });
  const session = await db.ownerSession.create({ data: { userId: owner.id, expiresAt: new Date(Date.now() + 60_000) } });
  const cookie = `${ownerSessionCookie(config)}=${signSession(config.jwtSecret, owner.id, session.id)}`;
  const server = createApp(db, config).listen(0, "127.0.0.1");
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  const request = (path: string, method = "GET", body?: object, origin = config.webOrigin) => fetch(base + "/api" + path, {
    method, body: JSON.stringify(body),
    headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json" },
  });
  const path = "/projects/" + project.id;
  const read = async () => (await (await request(path)).json()).project;
  const review = (draftId: string, decision: "accept" | "discard") => request(path + "/roadmap-draft", "POST", { draftId, decision });

  const input = { name: "Codex", projectId: project.id, client: "codex" } as const;
  assert.equal((await fetch(base + "/api/agents")).status, 401);
  assert.equal((await request("/agents", "POST", input, "https://example.org")).status, 403);
  assert.equal((await request("/agents", "POST", { ...input, projectId: foreign.id })).status, 404);
  assert.equal((await request("/agents", "POST", { ...input, role: "root" })).status, 400);
  const issued = await request("/agents", "POST", input);
  assert.equal(issued.status, 201);
  assert.equal(issued.headers.get("Cache-Control"), "no-store");
  const { agent, token } = await issued.json();
  const another = await createAgent(db, owner.id, { ...input, name: "Claude Code", client: "claude-code" });
  const unauthorized = await createAgent(db, other.id, { ...input, projectId: foreign.id });
  assert.ok(another && unauthorized);
  assert.equal(await authenticatePlanner(db, owner.githubId, unauthorized.token), null);
  assert.equal((await request("/agents/" + unauthorized.agent.id, "DELETE")).status, 404);
  const stored = await db.plannerAgent.findUniqueOrThrow({ where: { id: agent.id } });
  assert.notEqual(stored.tokenHash, token);
  const a = await authenticatePlanner(db, owner.githubId, token);
  const b = await authenticatePlanner(db, owner.githubId, another.token);
  assert.ok(a && b);
  const list = await (await request("/agents")).json();
  assert.equal(list.mcpUrl, base + "/mcp");
  assert.equal(list.agents.length, 2);
  assert.equal(JSON.stringify(list).includes(token), false);
  assert.equal(JSON.stringify(list).includes(stored.tokenHash), false);
  assert.ok(list.agents.every((item: { lastUsedAt: string }) => item.lastUsedAt));

  const results = await Promise.all([a, b].map((planner, index) =>
    submitRoadmap(db, planner, { markdown: "Proposal " + index, revision: 0 })));
  assert.deepEqual(results.map(({ status }) => status).sort(), ["pending", "submitted"]);
  const initial = await read();
  assert.equal(initial.roadmapMarkdown, null);
  assert.equal(initial.hasPlanner, true);
  const draft = initial.roadmapDraft;
  assert.equal((await request("/projects/" + foreign.id + "/roadmap-draft", "POST", { draftId: draft.id, decision: "accept" })).status, 404);
  const accepted = await Promise.all([review(draft.id, "accept"), review(draft.id, "accept")]);
  assert.deepEqual(accepted.map((response) => response.status).sort(), [204, 409]);
  const updated = await read();
  assert.equal(updated.roadmapRevision, 1);
  assert.equal(updated.roadmapMarkdown, draft.markdown);
  assert.equal(updated.roadmapDraft, null);

  assert.equal((await submitRoadmap(db, a, { markdown: "Old draft", revision: 1 })).status, "submitted");
  assert.equal((await request(path + "/roadmap", "PATCH", { markdown: "Manual update", revision: 1 })).status, 200);
  const stale = (await read()).roadmapDraft;
  assert.equal((await review(stale.id, "accept")).status, 409);
  assert.equal((await review(draft.id, "discard")).status, 409);
  assert.equal((await read()).roadmapMarkdown, "Manual update");
  assert.equal((await review(stale.id, "discard")).status, 204);
  assert.equal((await read()).roadmapDraft, null);
  assert.equal((await request("/agents/" + agent.id, "DELETE")).status, 204);
  assert.equal(await getPlannerProject(db, a), null);
  assert.equal((await submitRoadmap(db, a, { markdown: "Revoked", revision: 2 })).status, "revoked");
});
