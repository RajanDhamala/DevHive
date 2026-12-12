import assert from "node:assert/strict";
import { once } from "node:events";
import { request } from "node:http";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { createAgent, revokeAgent } from "../src/agents/service.js";
import { createApp } from "../src/app.js";
import { readAuthConfig } from "../src/auth/config.js";
import { ownerSessionCookie, signSession } from "../src/auth/session.js";
import { PrismaClient } from "../src/generated/prisma/client.js";

const databaseUrl = process.env.AUTH_TEST_DATABASE_URL;

test("independent MCP clients can read their assigned project and submit a draft for owner review", {
  skip: databaseUrl ? false : "Set AUTH_TEST_DATABASE_URL to a migrated test database",
}, async (t) => {
  assert.ok(databaseUrl);
  const config = readAuthConfig({
    CLIENT_ID: "mcp-test",
    CLIENT_SECRET: "mcp-test-secret",
    DATABASE_URL: databaseUrl,
    GITHUB_OWNER_ID: String(Date.now()),
    JWT_SECRET: "testing-only-mcp-jwt-secret-for-devhive",
  });
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  const owner = await db.user.create({ data: { githubId: config.ownerGithubId, githubLogin: "mcp-owner" } });
  t.after(async () => {
    await db.project.deleteMany({ where: { ownerId: owner.id } });
    await db.user.delete({ where: { id: owner.id } });
    await db.$disconnect();
  });
  const project = await db.project.create({ data: {
    ownerId: owner.id, name: "First project", instructions: "Test brief", roadmapRevision: 1, roadmapMarkdown: "Existing roadmap",
  } });
  const other = await db.project.create({ data: { ownerId: owner.id, name: "Second project" } });
  const first = await createAgent(db, owner.id, { name: "First planner", client: "codex", projectId: project.id });
  const second = await createAgent(db, owner.id, { name: "Second planner", client: "claude-code", projectId: other.id });
  assert.ok(first && second);

  const server = createApp(db, config).listen(0, "127.0.0.1");
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = new URL(`http://127.0.0.1:${address.port}/mcp`);
  const session = await db.ownerSession.create({ data: { userId: owner.id, expiresAt: new Date(Date.now() + 60_000) } });
  const cookie = `${ownerSessionCookie(config)}=${signSession(config.jwtSecret, owner.id, session.id)}`;
  const auth = { Authorization: `Bearer ${first.token}` };
  const post = (headers: Record<string, string>, body = "{}") => fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers }, body,
  });
  assert.equal((await post({ Cookie: cookie })).status, 401);
  assert.equal((await fetch(new URL("/api/projects", url), { headers: auth })).status, 401);
  assert.equal((await post({ Authorization: "Bearer invalid" })).status, 401);
  assert.equal((await post({ ...auth, Origin: "https://example.com" })).status, 403);
  const badHost = request(url, { method: "POST", headers: { ...auth, Host: "example.com" } });
  badHost.end();
  const [response] = await once(badHost, "response");
  response.resume();
  assert.equal(response.statusCode, 403);
  assert.equal((await fetch(url, { headers: auth })).status, 405);
  const malformed = await post({ ...auth, Cookie: cookie }, '{"invalid":"sensitive-test-input"');
  assert.equal(malformed.status, 400);
  assert.equal(malformed.headers.get("cache-control"), "no-store");
  const errorBody = await malformed.text();
  assert.equal([first.token, cookie, "sensitive-test-input"].some((value) => errorBody.includes(value)), false);
  assert.equal((await post(auth, "x".repeat(140_000))).status, 413);

  async function connect(name: string, token: string) {
    const client = new Client({ name, version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    t.after(() => client.close());
    await client.connect(transport);
    assert.equal(transport.sessionId, undefined);
    return client;
  }
  const [a, b] = await Promise.all([connect("first", first.token), connect("second", second.token)]);
  assert.deepEqual((await a.listTools()).tools.map((tool) => tool.name).sort(), ["get_project", "submit_roadmap"]);
  const call = async (client: Client, name: string, args: Record<string, unknown> = {}) =>
    CallToolResultSchema.parse(await client.callTool({ name, arguments: args }));
  const [aRead, bRead] = await Promise.all([call(a, "get_project"), call(b, "get_project")]);
  assert.equal(aRead.structuredContent?.id, project.id);
  assert.equal(aRead.structuredContent?.roadmapRevision, 1);
  assert.equal(bRead.structuredContent?.id, other.id);
  assert.equal(JSON.stringify(aRead).includes(first.token), false);
  assert.equal((await call(a, "get_project", { projectId: other.id })).isError, true);
  assert.equal((await call(a, "submit_roadmap", { projectId: other.id, markdown: "Wrong target", revision: 1 })).isError, true);
  assert.equal((await call(a, "submit_roadmap", { markdown: " ", revision: 1 })).isError, true);
  assert.equal((await call(a, "submit_roadmap", { markdown: "Outdated", revision: 0 })).isError, true);

  const draft = { markdown: "# New plan\n\n- Verify the checkout.", revision: 1 };
  const result = await call(a, "submit_roadmap", draft);
  assert.equal(result.structuredContent?.status, "submitted");
  assert.equal((await call(a, "submit_roadmap", { ...draft, markdown: "Replacement" })).isError, true);
  const saved = await db.project.findUniqueOrThrow({ where: { id: project.id }, include: { roadmapDraft: true } });
  assert.equal(saved.roadmapMarkdown, project.roadmapMarkdown);
  assert.equal(saved.roadmapDraft?.markdown, draft.markdown);
  assert.equal((await call(a, "get_project")).structuredContent?.hasPendingDraft, true);
  assert.equal(await db.roadmapDraft.count({ where: { projectId: other.id } }), 0);

  assert.ok(await revokeAgent(db, owner.id, first.agent.id));
  assert.equal((await post(auth)).status, 401);
  await assert.rejects(a.listTools());
  assert.equal((await call(b, "get_project")).structuredContent?.id, other.id);
});
