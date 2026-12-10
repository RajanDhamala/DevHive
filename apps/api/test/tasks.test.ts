import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { createApp } from "../src/app.js";
import { readAuthConfig } from "../src/auth/config.js";
import { ownerSessionCookie, signSession } from "../src/auth/session.js";
import { PrismaClient } from "../src/generated/prisma/client.js";

const databaseUrl = process.env.AUTH_TEST_DATABASE_URL;

test("task creation and status changes stay within the owner's projects", {
  skip: databaseUrl ? false : "Set AUTH_TEST_DATABASE_URL to a migrated test database",
}, async (t) => {
  assert.ok(databaseUrl);
  const config = readAuthConfig({
    CLIENT_ID: "task-test",
    CLIENT_SECRET: "task-test-secret",
    DATABASE_URL: databaseUrl,
    GITHUB_OWNER_ID: "778899",
    JWT_SECRET: "testing-only-owner-task-jwt-secret",
  });
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  t.after(() => db.$disconnect());

  const owner = await db.user.create({ data: { githubId: config.ownerGithubId, githubLogin: "task-owner" } });
  const other = await db.user.create({ data: { githubId: "889900", githubLogin: "other-task-owner" } });
  const project = await db.project.create({ data: { name: "Owner project", ownerId: owner.id } });
  const otherProject = await db.project.create({ data: { name: "Other project", ownerId: other.id } });
  const otherTask = await db.task.create({ data: { title: "Other task", projectId: otherProject.id } });
  const session = await db.ownerSession.create({
    data: { userId: owner.id, expiresAt: new Date(Date.now() + 5 * 60 * 1000) },
  });
  const cookie = `${ownerSessionCookie(config)}=${signSession(config.jwtSecret, owner.id, session.id)}`;

  const server = createApp(db, config).listen(0, "127.0.0.1");
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const endpoint = `http://127.0.0.1:${address.port}/api/tasks`;

  function send(path: string, method: string, body: unknown, origin = config.webOrigin) {
    return fetch(endpoint + path, {
      method,
      headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  const list = () => fetch(endpoint, { headers: { Cookie: cookie } });
  const details = { projectId: project.id, title: "  Implement tasks  ", description: "  " };
  assert.equal((await fetch(endpoint)).status, 401);
  assert.deepEqual(await (await list()).json(), { tasks: [] });
  assert.equal((await send("", "POST", details, "https://example.com")).status, 403);
  assert.equal((await send("", "POST", { ...details, projectId: otherProject.id })).status, 404);
  assert.equal((await send("", "POST", { ...details, priority: "INVALID" })).status, 400);

  const created = await send("", "POST", details);
  assert.equal(created.status, 201);
  const { task } = await created.json();
  assert.equal(task.projectId, project.id);
  assert.equal(task.title, "Implement tasks");
  assert.equal(task.description, null);
  assert.equal(task.status, "PENDING");
  assert.equal(task.priority, "MEDIUM");
  assert.ok(task.createdAt);

  assert.equal((await send(`/${otherTask.id}/status`, "PATCH", { status: "FAILED" })).status, 404);
  assert.equal((await send(`/${task.id}/status`, "PATCH", { status: "INVALID" })).status, 400);
  assert.equal((await send(`/${task.id}/status`, "PATCH", { status: "BLOCKED" }, "https://example.com")).status, 403);
  const updated = await send(`/${task.id}/status`, "PATCH", { status: "BLOCKED" });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).task.status, "BLOCKED");
  const { tasks } = await (await list()).json();
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].id, task.id);
  assert.equal(tasks[0].status, "BLOCKED");
});
