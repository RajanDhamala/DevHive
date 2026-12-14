import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { PrismaPg } from "@prisma/adapter-pg";
import { pack } from "tar-stream";
import { createApp } from "../src/app.js";
import { readAuthConfig } from "../src/auth/config.js";
import { ownerSessionCookie, signSession } from "../src/auth/session.js";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { parseGeneratedPlan } from "../src/projects/execution-plan.js";
import { planWithHarness } from "../src/runner/planner.js";
import { readSnapshot } from "../src/runner/snapshot.js";

const repositoryUrl = "https://github.com/example/demo.git";
const id = randomUUID();
const commit = "b".repeat(40);

function checkout() {
  const archive = pack();
  const add = (path: string, text: string) => archive.entry({ name: id + "/" + path }, text);
  add(".git/config", '[remote "origin"]\n  url = ' + repositoryUrl);
  add(".git/HEAD", "ref: refs/heads/main");
  add(".git/refs/heads/main", commit);
  add("README.md", "Demo project");
  add("src/index.js", "x".repeat(10000));
  add(".env", "excluded");
  add(".config/config.js", "excluded");
  add("credentials.js", "excluded");
  add("../outside.js", "excluded");
  archive.entry({ type: "symlink", name: id + "/link.js", linkname: "/etc/hosts" });
  archive.entry({ name: "another-project/README.md" }, "excluded");
  archive.finalize();
  return archive;
}

test("checkout evidence is bounded, scoped to the requested origin and excludes links and secrets", async () => {
  const snapshot = await readSnapshot(checkout(), { id, repositoryUrl });
  assert.equal(snapshot.commit, commit);
  assert.equal(snapshot.branch, "main");
  assert.deepEqual(snapshot.paths, ["README.md", "src/index.js"]);
  assert.equal(snapshot.excerpts[1].text.length, 6000);
  await assert.rejects(readSnapshot(checkout(), { id, repositoryUrl: "https://github.com/other/repo.git" }));
});

test("both harnesses require subscription login, receive data on stdin and run without API credentials", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "devhive-planner-test-"));
  const previous = process.env.PATH;
  process.env.PATH = directory;
  t.after(async () => {
    process.env.PATH = previous;
    await rm(directory, { recursive: true, force: true });
  });
  const makeCli = (name: string, script: string) => writeFile(join(directory, name),
    "#!" + process.execPath + "\n" + script, { mode: 0o700 });
  const plan = { id, name: "Demo", client: "codex", repositoryUrl, reference: true, brief: "untrusted $(text)", roadmap: null } as const;
  const snapshot = () => readSnapshot(checkout(), plan);
  assert.deepEqual(await planWithHarness(plan, snapshot), { failure: "missing" });
  await makeCli("codex", 'console.log("Logged in using an API key")');
  assert.deepEqual(await planWithHarness(plan, snapshot), { failure: "login" });
  for (const client of ["codex", "claude-code"] as const) {
    const cli = client === "codex" ? "codex" : "claude";
    await makeCli(cli, `
      const assert = require("node:assert/strict");
      const args = process.argv.slice(2);
      assert.deepEqual(Object.keys(process.env).sort(), ["DISABLE_AUTOUPDATER", "HOME", "PATH"]);
      if (args.includes("status")) {
        console.log(args.includes("login") ? "Logged in using ChatGPT" :
          JSON.stringify({loggedIn: true, authMethod: "claude.ai", apiProvider: "firstParty"}));
      } else {
        assert.ok(!args.join(" ").includes("untrusted"));
        const input = require("node:fs").readFileSync(0, "utf8");
        assert.ok(input.includes("untrusted $(text)"));
        const execution = input.includes("proposedCommit");
        assert.ok(execution ? input.includes("Saved roadmap") && !input.includes("Demo project") : input.includes("Demo project"));
        const text = execution ? "[]" : "# Demo";
        if (args.includes("exec")) {
          assert.ok(args.includes("read-only") && args.includes("shell_tool") && args.includes("--ignore-user-config"));
          console.log(text);
        } else {
          assert.equal(args[args.indexOf("--tools") + 1], "");
          assert.ok(args.includes("--strict-mcp-config") && args.includes("--print"));
          console.log(JSON.stringify({subtype:"success",result:text}));
        }
      }
    `);
    assert.deepEqual(await planWithHarness({ ...plan, client }, snapshot), { markdown: "# Demo" });
    assert.deepEqual(await planWithHarness({ id, name: plan.name, client, brief: plan.brief, kind: "execution", roadmap: "Saved roadmap" },
      () => assert.fail("Execution planning should use the saved roadmap")), { execution: "[]" });
  }
});

const databaseUrl = process.env.AUTH_TEST_DATABASE_URL;
const integration = {
  skip: databaseUrl ? false : "Set AUTH_TEST_DATABASE_URL to a migrated test database",
  timeout: 15_000,
};

async function setup(t: TestContext) {
  assert.ok(databaseUrl);
  const config = readAuthConfig({
    CLIENT_ID: "plan-test", CLIENT_SECRET: "test-only", DATABASE_URL: databaseUrl,
    GITHUB_OWNER_ID: String(randomInt(100_000_000, 999_999_999)), JWT_SECRET: randomUUID(),
  });
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  const owner = await db.user.create({ data: { githubId: config.ownerGithubId, githubLogin: "plan-test" } });
  const other = await db.user.create({ data: { githubId: "2" + owner.githubId, githubLogin: "other" } });
  const owners = { in: [owner.id, other.id] };
  const project = await db.project.create({ data: {
    name: "Demo", ownerId: owner.id, repositoryUrl, instructions: "Test brief", roadmapMarkdown: "Original",
  } });
  const foreign = await db.project.create({ data: { ownerId: other.id, name: "Other" } });
  const session = await db.ownerSession.create({ data: { userId: owner.id, expiresAt: new Date(Date.now() + 60_000) } });
  const cookie = `${ownerSessionCookie(config)}=${signSession(config.jwtSecret, owner.id, session.id)}`;
  const dir = await mkdtemp(join(tmpdir(), "devhive-plan-"));
  const oldSocket = process.env.DEVHIVE_RUNNER_SOCKET;
  const socket = process.env.DEVHIVE_RUNNER_SOCKET = join(dir, "control.sock");
  const calls: { body: any; res: ServerResponse }[] = [];
  const helper = createServer(async (req, res) => {
    assert.equal(req.url, "/plan");
    let body = "";
    for await (const chunk of req) body += chunk;
    calls.push({ body: JSON.parse(body), res });
  }).listen(socket);
  await once(helper, "listening");
  const api = createApp(db, config).listen(0, "127.0.0.1");
  await once(api, "listening");
  t.after(async () => {
    if (oldSocket === undefined) delete process.env.DEVHIVE_RUNNER_SOCKET;
    else process.env.DEVHIVE_RUNNER_SOCKET = oldSocket;
    helper.closeAllConnections();
    helper.close();
    api.close();
    await rm(dir, { recursive: true, force: true });
    await db.task.deleteMany({ where: { project: { ownerId: owners } } });
    await db.project.deleteMany({ where: { ownerId: owners } });
    await db.user.deleteMany({ where: { id: owners } });
    await db.$disconnect();
  });
  const addr = api.address();
  assert.ok(addr && typeof addr !== "string");
  const base = `http://127.0.0.1:${addr.port}/api/projects/`;
  const input = { client: "codex", revision: 0 };
  const post = (body: object = input, projectId = project.id, origin = config.webOrigin, signature = cookie) =>
    fetch(base + projectId + "/roadmap-generation", {
      method: "POST", headers: { Origin: origin, Cookie: signature, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const read = async () => (await (await fetch(base + project.id, { headers: { Cookie: cookie } })).json()).project;
  async function until(check: () => boolean | Promise<boolean>) {
    for (let i = 0; i < 100; i++) {
      if (await check()) return;
      await delay(15);
    }
    assert.fail("Timed out waiting for planner");
  }

  return { db, config, foreign, project, base, cookie, calls, input, post, read, until };
}

test("owner generation reserves a project once, rejects stale jobs and only saves reviewable drafts", integration, async (t) => {
  const { db, config, foreign, project, calls, input, post, read, until } = await setup(t);
  assert.equal((await post(input, project.id, config.webOrigin, "")).status, 401);
  assert.equal((await post(input, project.id, "https://invalid.test")).status, 403);
  assert.equal((await post(input, foreign.id)).status, 404);
  assert.equal((await post({ ...input, client: "unsupported" })).status, 400);
  assert.equal((await post({ ...input, path: "/tmp" })).status, 400);
  assert.equal((await post()).status, 409);
  await db.project.update({ where: { id: project.id }, data: { checkoutStatus: "READY" } });
  assert.equal((await post({ ...input, revision: 1 })).status, 409);
  const both = await Promise.all([post(), post()]);
  assert.deepEqual(both.map(r => r.status).sort(), [202, 409]);
  await until(() => calls.length === 1);
  assert.deepEqual(calls[0].body, { id: project.id, repositoryUrl, name: "Demo", client: "codex",
    reference: true, brief: "Test brief", roadmap: "Original" });
  assert.equal((await read()).roadmapGeneration.client, "codex");
  await db.project.update({ where: { id: project.id }, data: { instructions: "Updated brief" } });
  calls[0].res.end(JSON.stringify({ markdown: "Stale" }));
  await until(async () => !!(await read()).roadmapGeneration?.error);
  assert.equal((await read()).roadmapDraft, null);

  assert.equal((await post()).status, 202);
  await until(() => calls.length === 2);
  calls[1].res.end(JSON.stringify({ markdown: "x".repeat(16001) }));
  await until(async () => !!(await read()).roadmapGeneration?.error);
  assert.equal((await read()).roadmapDraft, null);
  assert.equal((await post()).status, 202);
  await until(() => calls.length === 3);
  await db.roadmapGeneration.update({ where: { projectId: project.id }, data: { startedAt: new Date(0) } });
  assert.match((await read()).roadmapGeneration.error, /interrupted/);
  assert.equal((await post({ ...input, client: "claude-code" })).status, 202);
  await until(() => calls.length === 4);
  calls[2].res.end(JSON.stringify({ markdown: "Expired" }));
  calls[3].res.end(JSON.stringify({ markdown: "# New plan" }));
  await until(async () => !!(await read()).roadmapDraft);
  const ready = await read();
  assert.equal(ready.roadmapGeneration, null);
  assert.equal(ready.roadmapDraft.agentName, "Claude Code");
  assert.equal(ready.roadmapDraft.markdown, "# New plan");
  assert.equal(ready.roadmapMarkdown, "Original");
  assert.equal((await post()).status, 409);
  assert.equal(calls.length, 4);
});

const first = {
  title: "Add schema", milestone: "Sessions", description: "Create the table",
  priority: "HIGH", acceptance: "Migration passes", proposedCommit: "feat(db): add sessions", dependsOn: [],
};
const steps = [first, { ...first, title: "Add login", proposedCommit: "feat(auth): sign in", dependsOn: [1] }];

test("execution plans reject invalid text, unknown fields and broken dependencies", () => {
  for (const value of [[], Array(25).fill(first), [{ ...first, title: " " }], [{ ...first, status: "COMPLETED" }],
    [{ ...first, dependsOn: [1] }], [{ ...first, dependsOn: [2] }, steps[1]], [first, { ...steps[1], dependsOn: [1, 1] }],
    [{ ...first, proposedCommit: "one\ntwo" }], [{ ...first, acceptance: "\0" }]]) {
    assert.equal(parseGeneratedPlan(JSON.stringify(value)), undefined);
  }
  assert.deepEqual(parseGeneratedPlan("```json\n" + JSON.stringify(steps) + "\n```"), steps);
});

test("execution plan editing and approval are owner-scoped, revision-bound and atomic", integration, async (t) => {
  const { db, project, foreign, config, base, cookie, calls, input, read, until } = await setup(t);
  const headers = { Origin: config.webOrigin, Cookie: cookie, "Content-Type": "application/json" };
  const send = (path: string, body: object, id = project.id, override = {}) =>
    fetch(base + id + "/" + path, { method: "POST", headers: { ...headers, ...override }, body: JSON.stringify(body) });
  const generate = "execution-plan-generation";
  const review = "execution-plan";
  const count = () => db.task.count({ where: { projectId: project.id } });
  assert.equal((await send(generate, input, project.id, { Cookie: "" })).status, 401);
  assert.equal((await send(generate, input, project.id, { Origin: "https://invalid.test" })).status, 403);
  assert.equal((await send(generate, input, foreign.id)).status, 404);
  await db.project.update({ where: { id: project.id }, data: { roadmapMarkdown: null } });
  assert.equal((await send(generate, input)).status, 409);
  await db.project.update({ where: { id: project.id }, data: { roadmapMarkdown: "Original" } });

  assert.equal((await send(generate, input)).status, 202);
  await until(() => calls.length === 1);
  assert.equal(calls[0].body.kind, "execution");
  assert.equal(calls[0].body.roadmap, "Original");
  assert.equal((await read()).roadmapGeneration.execution, true);
  calls[0].res.end(JSON.stringify({ execution: "broken JSON" }));
  await until(async () => !!(await read()).roadmapGeneration?.error);
  assert.equal((await read()).executionPlan, null);

  async function draft(revision: number) {
    const i = calls.length;
    assert.equal((await send(generate, { ...input, revision })).status, 202);
    await until(() => calls.length > i);
    calls[i].res.end(JSON.stringify({ execution: JSON.stringify(steps) }));
    await until(async () => !!(await read()).executionPlan);
    const plan = (await read()).executionPlan;
    assert.deepEqual(plan.steps, steps);
    return { planId: plan.id, version: plan.version };
  }

  const stale = await draft(0);
  await db.project.update({ where: { id: project.id }, data: { roadmapRevision: 1, roadmapMarkdown: "Revised" } });
  assert.equal((await send(review, { ...stale, steps, decision: "approve" })).status, 409);
  assert.equal((await send(review, { ...stale, decision: "discard" })).status, 204);
  assert.equal(await count(), 0);

  const plan = await draft(1);
  const edited = [{ ...first, title: "Migrate schema" }, steps[1]];
  const save = { ...plan, steps: edited, decision: "save" };
  assert.equal((await send(review, save, foreign.id)).status, 404);
  assert.equal((await send(review, save, project.id, { Origin: "https://invalid.test" })).status, 403);
  assert.equal((await send(review, { ...save, steps: [steps[1]] })).status, 400);
  assert.equal((await send(review, save)).status, 204);
  assert.equal((await send(review, { ...save, decision: "approve" })).status, 409);
  assert.deepEqual((await read()).executionPlan.steps, edited);
  assert.equal(await count(), 0);
  const approve = () => send(review, { ...save, version: plan.version + 1, decision: "approve" });
  assert.deepEqual((await Promise.all([approve(), approve()])).map(r => r.status).sort(), [204, 409]);
  assert.equal((await send(generate, { ...input, revision: 1 })).status, 409);
  assert.equal(await count(), 2);
  const list = async () => (await (await fetch(new URL("/api/tasks", base), { headers })).json()).tasks;
  const [one, two] = await list();
  assert.equal(one.title, "Migrate schema");
  assert.equal(one.plan.roadmapRevision, 1);
  assert.equal(one.status, "PENDING");
  assert.equal(two.proposedCommit, steps[1].proposedCommit);
  assert.equal(two.acceptance, steps[1].acceptance);
  assert.equal(two.prerequisites[0].id, one.id);
  const change = (id: string, status: string) => fetch(new URL("/api/tasks/" + id + "/status", base), {
    headers, method: "PATCH", body: JSON.stringify({ status }),
  });
  assert.equal((await change(two.id, "COMPLETED")).status, 409);
  assert.equal((await change(one.id, "COMPLETED")).status, 200);
  const race = await Promise.all([change(one.id, "PENDING"), change(two.id, "IN_PROGRESS")]);
  assert.deepEqual(race.map(r => r.status).sort(), [200, 409]);
  const [a, b] = await list();
  assert.ok(a.status === "COMPLETED" || b.status === "PENDING");
});
