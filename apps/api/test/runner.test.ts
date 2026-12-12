import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { createApp } from "../src/app.js";
import { readAuthConfig } from "../src/auth/config.js";
import { ownerSessionCookie, signSession } from "../src/auth/session.js";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { watchRunnerAvailability } from "../src/runner/client.js";

const databaseUrl = process.env.AUTH_TEST_DATABASE_URL;
const close = (server: Server) => new Promise<void>((resolve, reject) => {
  server.close((error) => error ? reject(error) : resolve());
});

test("the runner watcher requests a missing helper and reconnects when it starts", { timeout: 5_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "devhive-helper-test-"));
  const socket = join(directory, "control.sock");
  const helper = createServer((_req, res) => {
    res.writeHead(200);
    res.flushHeaders();
  });
  let starts = 0;
  const connected = new Promise<void>((resolve) => {
    const stop = watchRunnerAvailability(socket, resolve, () => {
      starts++;
      helper.listen(socket);
    });
    t.after(async () => {
      stop();
      if (helper.listening) await close(helper);
      await rm(directory, { recursive: true, force: true });
    });
  });
  await connected;
  assert.equal(starts, 1);
});

test("the runner API forwards only fixed operations from the authenticated owner", {
  skip: databaseUrl ? false : "Set AUTH_TEST_DATABASE_URL to a migrated test database",
}, async (t) => {
  assert.ok(databaseUrl);
  const config = readAuthConfig({
    CLIENT_ID: "runner-test",
    CLIENT_SECRET: "runner-test-secret",
    DATABASE_URL: databaseUrl,
    GITHUB_OWNER_ID: "9876543",
    JWT_SECRET: "testing-only-runner-jwt-secret-for-devhive",
  });
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  t.after(() => db.$disconnect());
  const owner = await db.user.create({ data: { githubId: config.ownerGithubId, githubLogin: "runner-owner" } });
  const other = await db.user.create({ data: { githubId: "9876544", githubLogin: "other-runner-user" } });

  async function cookieFor(userId: string) {
    const session = await db.ownerSession.create({ data: { userId, expiresAt: new Date(Date.now() + 60_000) } });
    return `${ownerSessionCookie(config)}=${signSession(config.jwtSecret, userId, session.id)}`;
  }
  const cookie = await cookieFor(owner.id);
  const otherCookie = await cookieFor(other.id);
  const directory = await mkdtemp(join(tmpdir(), "devhive-runner-test-"));
  const socket = join(directory, "control.sock");
  const previousSocket = process.env.DEVHIVE_RUNNER_SOCKET;
  process.env.DEVHIVE_RUNNER_SOCKET = socket;
  t.after(async () => {
    if (previousSocket === undefined) delete process.env.DEVHIVE_RUNNER_SOCKET;
    else process.env.DEVHIVE_RUNNER_SOCKET = previousSocket;
    await rm(directory, { recursive: true, force: true });
  });

  const calls: string[] = [];
  const helper = createServer((req, res) => {
    calls.push(`${req.method} ${req.url}`);
    res.writeHead(req.method === "GET" ? 200 : 202, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ state: req.method === "GET" ? "stopped" : "starting", message: null }));
  }).listen(socket);
  t.after(async () => { if (helper.listening) await close(helper); });
  await once(helper, "listening");

  const server = createApp(db, config).listen(0, "127.0.0.1");
  t.after(() => close(server));
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api/runner`;

  assert.equal((await fetch(`${base}/status`)).status, 401);
  assert.equal((await fetch(`${base}/status`, { headers: { Cookie: otherCookie } })).status, 401);
  assert.equal((await fetch(`${base}/start`, { method: "POST", headers: { Cookie: cookie, Origin: "https://example.com" } })).status, 403);

  const headers = { Cookie: cookie, Origin: config.webOrigin };
  assert.equal((await fetch(`${base}/start`, { method: "POST", headers, body: JSON.stringify({ action: "ignored" }) })).status, 400);
  assert.equal((await fetch(`${base}/stop?service=postgres`, { method: "POST", headers })).status, 400);
  assert.equal((await fetch(`${base}/exec`, { method: "POST", headers })).status, 404);
  assert.deepEqual(calls, []);

  const status = await fetch(`${base}/status`, { headers });
  assert.equal(status.status, 200);
  assert.deepEqual(await status.json(), { state: "stopped", message: null });
  for (const action of ["start", "stop", "restart"]) {
    assert.equal((await fetch(`${base}/${action}`, { method: "POST", headers })).status, 202);
  }
  assert.deepEqual(calls, ["GET /status", "POST /start", "POST /stop", "POST /restart"]);

  await close(helper);
  assert.equal((await fetch(`${base}/status`, { headers })).status, 503);
  assert.equal((await fetch(`http://127.0.0.1:${address.port}/api/projects`, { headers })).status, 200);
});
