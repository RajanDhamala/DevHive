import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { createApp } from "../src/app.js";
import { readAuthConfig } from "../src/auth/config.js";
import { ownerSessionCookie, signSession } from "../src/auth/session.js";
import { PrismaClient } from "../src/generated/prisma/client.js";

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

  const server = createApp(db, config).listen(0, "127.0.0.1");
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

  const read = () => fetch(endpoint, { headers: { Cookie: cookie } });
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

  const untitled = await send("", "POST", { repositoryUrl: " https://github.com/example/Another%20Repo.git/ " });
  assert.equal(untitled.status, 201);
  assert.equal((await untitled.json()).project.name, "Another Repo");
  const blankTitle = await send("", "POST", { name: " ", repositoryUrl: "https://github.com/example/blank-title" });
  assert.equal(blankTitle.status, 201);
  assert.equal((await blankTitle.json()).project.name, "blank-title");
});
