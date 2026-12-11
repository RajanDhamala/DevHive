import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { PrismaPg } from "@prisma/adapter-pg";
import { createApp } from "../src/app.js";
import { readAuthConfig } from "../src/auth/config.js";
import { ownerSessionCookie, signSession } from "../src/auth/session.js";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { createProjectCheckoutWorker, processProjectCheckout } from "../src/projects/checkouts.js";

const databaseUrl = process.env.AUTH_TEST_DATABASE_URL;

test("owner can create and list projects, update status, and only access own records", {
  skip: databaseUrl ? false : "Set AUTH_TEST_DATABASE_URL to a migrated test database",
}, async (t) => {
  assert.ok(databaseUrl);
  const config = readAuthConfig({
    CLIENT_ID: "project-test",
    CLIENT_SECRET: "project-test-secret",
    DATABASE_URL: databaseUrl,
    GITHUB_OWNER_ID: "445566",
    JWT_SECRET: "testing-only-project-jwt-secret-for-devhive",
  });
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  t.after(() => db.$disconnect());

  const owner = await db.user.create({ data: { githubId: config.ownerGithubId, githubLogin: "project-owner" } });
  const other = await db.user.create({ data: { githubId: "667788", githubLogin: "other-owner" } });
  const otherProject = await db.project.create({ data: { name: "Private to the other owner", ownerId: other.id } });
  const session = await db.ownerSession.create({
    data: { userId: owner.id, expiresAt: new Date(Date.now() + 5 * 60 * 1000) },
  });
  const cookie = `${ownerSessionCookie(config)}=${signSession(config.jwtSecret, owner.id, session.id)}`;

  let worker: ReturnType<typeof createProjectCheckoutWorker> | undefined;
  const server = createApp(db, config, undefined, undefined, () => worker?.wake()).listen(0, "127.0.0.1");
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const endpoint = `http://127.0.0.1:${address.port}/api/projects`;

  function send(path: string, method: string, body: unknown, origin = config.webOrigin) {
    return fetch(endpoint + path, {
      method,
      headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  const read = (path = "") => fetch(endpoint + path, { headers: { Cookie: cookie } });
  assert.equal((await fetch(endpoint)).status, 401);
  assert.deepEqual(await (await read()).json(), { projects: [] });
  assert.equal((await send("", "POST", { name: "Blocked" }, "https://example.com")).status, 403);
  const missingRepository = await send("", "POST", { name: "Missing repository" });
  assert.equal(missingRepository.status, 400);
  assert.deepEqual(await missingRepository.json(), { error: "Enter a repository URL." });
  assert.equal((await send("", "POST", { repositoryUrl: " " })).status, 400);
  assert.equal((await send("", "POST", { name: "Unsafe link", repositoryUrl: "javascript:alert(1)" })).status, 400);
  assert.equal((await send("", "POST", { repositoryUrl: "https://user:password@example.com/repo" })).status, 400);
  assert.equal((await send("", "POST", { name: "Invalid owner", repositoryUrl: "https://github.com/example/demo", ownerId: other.id })).status, 400);

  const created = await send("", "POST", {
    name: "  DevHive test project ",
    repositoryUrl: "https://github.com/example/demo",
    instructions: "Start with the README.\nRecord how to run the tests.",
  });
  assert.equal(created.status, 201);
  const { project } = await created.json();
  assert.equal(project.name, "DevHive test project");
  assert.equal(project.repositoryUrl, "https://github.com/example/demo");
  assert.equal(project.instructions, "Start with the README.\nRecord how to run the tests.");
  assert.equal(project.status, "PENDING");
  assert.ok(project.createdAt);

  assert.equal((await send(`/${otherProject.id}/status`, "PATCH", { status: "FAILED" })).status, 404);
  assert.equal((await send(`/${project.id}/status`, "PATCH", { status: "INVALID" })).status, 400);
  assert.equal((await send(`/${project.id}/status`, "PATCH", { status: "PAUSED" }, "https://example.com")).status, 403);

  const updated = await send(`/${project.id}/status`, "PATCH", { status: "COMPLETED" });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).project.status, "COMPLETED");
  const list = await (await read()).json();
  assert.deepEqual(list.projects.map(({ id, status }: { id: string; status: string }) => ({ id, status })), [
    { id: project.id, status: "COMPLETED" },
  ]);

  const detail = `/${project.id}`;
  assert.equal((await fetch(endpoint + detail)).status, 401);
  assert.equal((await read(`/${otherProject.id}`)).status, 404);
  const initialRoadmap = (await (await read(detail)).json()).project;
  assert.equal(initialRoadmap.roadmapMarkdown, null);
  assert.equal(initialRoadmap.roadmapRevision, 0);
  assert.equal(initialRoadmap.roadmapUpdatedAt, null);
  assert.equal(initialRoadmap.checkoutStatus, "QUEUED");
  assert.equal(initialRoadmap.workspacePath, null);
  assert.equal("roadmapMarkdown" in list.projects[0], false);

  const brief = `${detail}/brief`;
  const changeBrief = { markdown: "## Review the app\n\n- Trace the startup path.", expectedMarkdown: project.instructions };
  assert.equal((await send(`/${otherProject.id}/brief`, "PATCH", changeBrief)).status, 404);
  assert.equal((await send(brief, "PATCH", changeBrief, "https://example.com")).status, 403);
  assert.equal((await send(brief, "PATCH", { ...changeBrief, markdown: "x".repeat(10001) })).status, 400);
  const briefEdits = await Promise.all([
    send(brief, "PATCH", changeBrief),
    send(brief, "PATCH", { ...changeBrief, markdown: "## Review the tests" }),
  ]);
  assert.deepEqual(briefEdits.map((response) => response.status).sort(), [200, 409]);
  const { project: savedBrief } = await briefEdits.find((response) => response.ok)!.json();
  assert.equal((await (await read(detail)).json()).project.instructions, savedBrief.instructions);
  const clearedBrief = await send(brief, "PATCH", { markdown: "", expectedMarkdown: savedBrief.instructions });
  assert.equal(clearedBrief.status, 200);
  assert.equal((await clearedBrief.json()).project.instructions, null);

  const roadmap = `${detail}/roadmap`;
  assert.equal((await send(`/${otherProject.id}/roadmap`, "PATCH", { markdown: "# Private", revision: 0 })).status, 404);
  assert.equal((await send(roadmap, "PATCH", { markdown: "# Wrong origin", revision: 0 }, "https://example.com")).status, 403);
  assert.equal((await send(roadmap, "PATCH", { markdown: " ", revision: 0 })).status, 400);
  assert.equal((await send(roadmap, "PATCH", { markdown: "x".repeat(16001), revision: 0 })).status, 400);

  const concurrent = await Promise.all([
    send(roadmap, "PATCH", { markdown: "## Milestone A\n\n- Verify the entry point.\n", revision: 0 }),
    send(roadmap, "PATCH", { markdown: "## Milestone B\n\n- Verify the tests.\n", revision: 0 }),
  ]);
  assert.deepEqual(concurrent.map((response) => response.status).sort(), [200, 409]);
  const { project: saved } = await concurrent.find((response) => response.ok)!.json();
  const readback = (await (await read(detail)).json()).project;
  assert.equal(readback.roadmapMarkdown, saved.roadmapMarkdown);
  assert.equal(readback.roadmapRevision, 1);
  assert.ok(readback.roadmapUpdatedAt);
  assert.equal(readback.status, "COMPLETED");

  const revised = "## Revised plan\n\n- Inspect the repo.  \n- Add a check.\n";
  const edit = await send(roadmap, "PATCH", { markdown: revised, revision: 1 });
  assert.equal(edit.status, 200);
  const edited = (await edit.json()).project;
  assert.equal(edited.roadmapMarkdown, revised);
  assert.equal(edited.roadmapRevision, 2);

  assert.equal((await send(`/${otherProject.id}/checkout`, "POST", undefined)).status, 404);
  assert.equal((await send(`${detail}/checkout`, "POST", undefined, "https://example.com")).status, 403);
  const directory = await mkdtemp(join(tmpdir(), "devhive-checkout-test-"));
  const socket = join(directory, "control.sock");
  let runnerState = "stopped";
  let statusReads = 0;
  let availabilityStream: ServerResponse | undefined;
  const helperEvents = new EventEmitter();
  const checkouts: unknown[] = [];
  const helper = createServer(async (req, res) => {
    if (req.url === "/checkout") {
      let body = "";
      req.setEncoding("utf8");
      for await (const chunk of req) body += chunk;
      checkouts.push(JSON.parse(body));
      res.end(JSON.stringify({ ready: true }));
    } else if (req.url === "/checkout-events") {
      availabilityStream = res;
      res.writeHead(200);
      res.flushHeaders();
    } else {
      statusReads++;
      res.end(JSON.stringify({ state: runnerState, message: null }));
      helperEvents.emit("status");
    }
  }).listen(socket);
  t.after(async () => {
    worker?.stop();
    availabilityStream?.destroy();
    await new Promise<void>((resolve, reject) => helper.close((error) => error ? reject(error) : resolve()));
    await rm(directory, { recursive: true, force: true });
  });
  await once(helper, "listening");

  await processProjectCheckout(db, owner.githubId, socket);
  assert.deepEqual(checkouts, []);
  assert.equal((await (await read(detail)).json()).project.checkoutStatus, "QUEUED");
  runnerState = "running";
  await Promise.all([processProjectCheckout(db, owner.githubId, socket), processProjectCheckout(db, owner.githubId, socket)]);
  assert.deepEqual(checkouts, [{ id: project.id, repositoryUrl: "https://github.com/example/demo.git" }]);
  const ready = (await (await read(detail)).json()).project;
  assert.equal(ready.checkoutStatus, "READY");
  assert.equal(ready.workspacePath, `/workspace/projects/${project.id}`);
  assert.equal(ready.roadmapMarkdown, revised);
  assert.equal((await send(`${detail}/checkout`, "POST", undefined)).status, 202);
  assert.equal((await (await read(detail)).json()).project.checkoutStatus, "READY");

  const untitled = await send("", "POST", { repositoryUrl: " https://github.com/example/Another%20Repo.git/ " });
  assert.equal(untitled.status, 201);
  assert.equal((await untitled.json()).project.name, "Another Repo");
  const blankTitle = await send("", "POST", { name: " ", repositoryUrl: "https://github.com/example/blank-title" });
  assert.equal(blankTitle.status, 201);
  assert.equal((await blankTitle.json()).project.name, "blank-title");
  const queued = await send("", "POST", { repositoryUrl: "https://github.com/example/queued" });
  assert.equal(queued.status, 201);

  async function waitForCheckout(id: string) {
    const timeout = AbortSignal.timeout(3_000);
    while ((await (await read(`/${id}`)).json()).project.checkoutStatus !== "READY") {
      await delay(15, undefined, { signal: timeout });
    }
  }

  runnerState = "stopped";
  statusReads = 0;
  worker = createProjectCheckoutWorker(db, owner.githubId, socket);
  worker.start();
  await once(helperEvents, "status", { signal: AbortSignal.timeout(2_000) });
  await delay(5_100);
  assert.equal(statusReads, 1, "Waiting for the runner does not poll for status.");
  assert.equal(checkouts.length, 1);

  assert.ok(availabilityStream);
  const queuedProjects = await db.project.findMany({ where: { ownerId: owner.id, checkoutStatus: "QUEUED" } });
  assert.equal(queuedProjects.length, 2);
  runnerState = "running";
  availabilityStream.write("available\n");
  await Promise.all(queuedProjects.map(({ id }) => waitForCheckout(id)));
  assert.equal(checkouts.length, 3, "One event drains both queued projects.");

  const automatic = await send("", "POST", { repositoryUrl: "https://github.com/example/automatic" });
  assert.equal(automatic.status, 201);
  const { project: automaticProject } = await automatic.json();
  await waitForCheckout(automaticProject.id);
  assert.equal(checkouts.length, 4, "Creating a project wakes the worker.");

  await db.project.update({ where: { id: automaticProject.id }, data: { checkoutStatus: "FAILED" } });
  assert.equal((await send(`/${automaticProject.id}/checkout`, "POST", undefined)).status, 202);
  await waitForCheckout(automaticProject.id);
  assert.equal(checkouts.length, 5, "Retrying a project wakes the worker.");

  await db.project.update({
    where: { id: automaticProject.id },
    data: { checkoutStatus: "CLONING", checkoutAt: new Date(Date.now() - 120_000 + 1_500) },
  });
  availabilityStream.destroy();
  await waitForCheckout(automaticProject.id);
  assert.equal(checkouts.length, 6, "Reconnect recovers an interrupted checkout when its claim expires.");
});
