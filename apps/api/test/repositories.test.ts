import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { createApp } from "../src/app.js";
import { readAuthConfig } from "../src/auth/config.js";
import { ownerSessionCookie, signSession } from "../src/auth/session.js";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { createGitHubRepositories } from "../src/github/repositories.js";

const databaseUrl = process.env.AUTH_TEST_DATABASE_URL;

test("repository management checks owner, remote state, and explicit deletion confirmation", {
  skip: databaseUrl ? false : "Set AUTH_TEST_DATABASE_URL to a migrated test database",
}, async (t) => {
  assert.ok(databaseUrl);
  const config = readAuthConfig({
    CLIENT_ID: "repository-test",
    CLIENT_SECRET: "test-only",
    DATABASE_URL: databaseUrl,
    GITHUB_OWNER_ID: "775511",
    JWT_SECRET: "testing-only-repository-jwt-secret-for-devhive",
  });
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  t.after(() => db.$disconnect());
  const owner = await db.user.create({ data: { githubId: config.ownerGithubId, githubLogin: "repo-owner" } });
  const other = await db.user.create({ data: { githubId: "775512", githubLogin: "another-repo-owner" } });
  const otherProject = await db.project.create({
    data: { name: "Other owner", repositoryUrl: "https://github.com/repo-owner/demo", ownerId: other.id },
  });
  const external = await db.project.create({
    data: { name: "Linked third-party repository", repositoryUrl: "https://github.com/another-repo-owner/demo", ownerId: owner.id, checkoutStatus: "READY" },
  });
  const session = await db.ownerSession.create({ data: { userId: owner.id, expiresAt: new Date(Date.now() + 300_000) } });
  const cookie = `${ownerSessionCookie(config)}=${signSession(config.jwtSecret, owner.id, session.id)}`;

  const ownerId = Number(config.ownerGithubId);
  let remote = {
    id: 701,
    name: "demo",
    owner: { id: ownerId, login: "repo-owner" },
    private: true,
    updated_at: "2026-12-10T09:00:00Z",
    pushed_at: null,
  };
  let deleted = false;
  const mutations: string[] = [];
  const github = createGitHubRepositories("fake-repository-credential", async (url, init) => {
    const pathname = new URL(String(url)).pathname;
    assert.equal(new URL(String(url)).origin, "https://api.github.com");
    assert.equal(init?.redirect, "manual");
    if (pathname === "/user") return Response.json({ id: ownerId });
    if (pathname === "/user/repos" && init?.method === "POST") {
      const input = JSON.parse(String(init.body));
      if (input.name === "demo") assert.deepEqual(input, { name: "demo", description: "A test repository", private: true });
      mutations.push("create");
      remote = { ...remote, name: input.name, private: input.private };
      deleted = false;
      return Response.json(remote, { status: 201 });
    }
    if (pathname !== `/repos/repo-owner/${remote.name}` || deleted) return new Response(null, { status: 404 });
    if (init?.method === "PATCH") {
      mutations.push("rename");
      remote = { ...remote, ...JSON.parse(String(init.body)) };
    }
    if (init?.method === "DELETE") {
      mutations.push("delete");
      deleted = true;
      return new Response(null, { status: 204 });
    }
    return Response.json(remote);
  });
  const server = createApp(db, config, undefined, undefined, undefined, github).listen(0, "127.0.0.1");
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const endpoint = `http://127.0.0.1:${address.port}/api/projects`;

  function send(path: string, method = "GET", body?: unknown, origin = config.webOrigin) {
    return fetch(endpoint + path, {
      method,
      headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  const newProject = { name: "Demo project", repository: { name: "demo", description: "A test repository" } };
  assert.equal((await send("/with-repository", "POST", { ...newProject, name: "" })).status, 400);
  assert.equal((await fetch(`${endpoint}/with-repository`, { method: "POST" })).status, 401);
  const created = await send("/with-repository", "POST", newProject);
  assert.equal(created.status, 201);
  const { project } = await created.json();
  assert.equal(project.repositoryUrl, "https://github.com/repo-owner/demo");
  assert.equal(project.destinationRepositoryUrl, project.repositoryUrl);
  const detail = (await (await send(`/${project.id}`)).json()).project;
  assert.equal(detail.checkoutStatus, null);
  assert.equal(detail.canCheckout, false);
  assert.equal(detail.repositoryManagement, "available");
  const externalDetail = (await (await send(`/${external.id}`)).json()).project;
  assert.equal(externalDetail.repositoryManagement, "destination-required");
  assert.equal(externalDetail.destinationRepositoryUrl, null);
  const forbidden = await send(`/${external.id}/repository`);
  assert.equal(forbidden.status, 400);
  assert.equal((await send(`/${external.id}/destination-repository`, "POST", { repositoryUrl: external.repositoryUrl })).status, 403);
  const added = await send(`/${external.id}/destination-repository`, "POST", { repositoryUrl: project.destinationRepositoryUrl });
  assert.equal(added.status, 201);
  const attached = (await added.json()).project;
  assert.equal(attached.repositoryUrl, external.repositoryUrl);
  assert.equal(attached.destinationRepositoryUrl, project.destinationRepositoryUrl);
  assert.equal(attached.workspacePath, externalDetail.workspacePath);
  assert.equal((await send(`/${external.id}/destination-repository`, "POST", { repositoryUrl: project.destinationRepositoryUrl })).status, 409);

  const linked = await db.project.create({
    data: { name: "Existing checkout", repositoryUrl: "http://github.com/repo-owner/demo.git/", ownerId: owner.id, checkoutStatus: "READY" },
  });
  const repositoryPath = `/${external.id}/repository`;
  async function snapshot() {
    const { repository: { id, fullName, revision } } = await (await send(repositoryPath)).json();
    return { id, fullName, revision };
  }
  assert.equal((await send(`/${otherProject.id}/repository`)).status, 404);
  const stale = await snapshot();
  remote.updated_at = "2026-12-10T09:10:00Z";
  assert.equal((await send(repositoryPath, "PATCH", { expected: stale, name: "renamed" })).status, 409);
  assert.deepEqual(mutations, ["create"]);
  const renamed = await send(repositoryPath, "PATCH", { expected: await snapshot(), name: "renamed" });
  assert.equal(renamed.status, 200);
  const renamedProject = (await renamed.json()).project;
  assert.equal(renamedProject.repositoryUrl, external.repositoryUrl);
  assert.equal(renamedProject.destinationRepositoryUrl, "https://github.com/repo-owner/renamed");
  assert.equal(renamedProject.checkoutStatus, "READY");
  const linkedAfterRename = await db.project.findUniqueOrThrow({ where: { id: linked.id } });
  assert.equal(linkedAfterRename.repositoryUrl, "https://github.com/repo-owner/renamed");
  assert.equal(linkedAfterRename.checkoutStatus, "QUEUED");
  assert.equal(linkedAfterRename.previousCheckoutUrl, "https://github.com/repo-owner/demo.git");

  const expected = await snapshot();
  assert.equal((await send(repositoryPath, "DELETE", { expected, confirmation: "demo" })).status, 400);
  const deletion = { expected, confirmation: expected.fullName };
  assert.equal((await send(repositoryPath, "DELETE", deletion, "https://example.com")).status, 403);
  assert.deepEqual(mutations, ["create", "rename"]);
  const replies = await Promise.all([send(repositoryPath, "DELETE", deletion), send(repositoryPath, "DELETE", deletion)]);
  assert.equal(replies.filter((reply) => reply.ok).length, 1);
  assert.deepEqual(mutations, ["create", "rename", "delete"]);
  assert.equal((await db.project.findUniqueOrThrow({ where: { id: project.id } })).repositoryUrl, null);
  const externalAfterDelete = (await (await send(`/${external.id}`)).json()).project;
  assert.equal(externalAfterDelete.repositoryUrl, external.repositoryUrl);
  assert.equal(externalAfterDelete.destinationRepositoryUrl, null);
  assert.equal(externalAfterDelete.workspacePath, externalDetail.workspacePath);
  const local = (await (await send(`/${linked.id}`)).json()).project;
  assert.equal(local.repositoryUrl, null);
  assert.equal(local.workspacePath, `/workspace/projects/${linked.id}`);
  assert.equal((await db.project.findUniqueOrThrow({ where: { id: otherProject.id } })).repositoryUrl, otherProject.repositoryUrl);

  const newDestination = await send(`/${external.id}/destination-repository`, "POST", { repository: { name: "new-destination" } });
  assert.equal(newDestination.status, 201);
  assert.equal((await newDestination.json()).project.destinationRepositoryUrl, "https://github.com/repo-owner/new-destination");
  const withReference = await send("/with-repository", "POST", {
    name: "Another project",
    referenceRepositoryUrl: external.repositoryUrl,
    repository: { name: "another-destination" },
  });
  assert.equal(withReference.status, 201);
  const { project: another } = await withReference.json();
  assert.equal(another.repositoryUrl, external.repositoryUrl);
  assert.equal(another.destinationRepositoryUrl, "https://github.com/repo-owner/another-destination");
  const anotherDetail = (await (await send(`/${another.id}`)).json()).project;
  assert.equal(anotherDetail.checkoutStatus, "QUEUED");
});
