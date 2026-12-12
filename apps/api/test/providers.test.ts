import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { EventEmitter, once } from "node:events";
import test from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { createApp } from "../src/app.js";
import { readAuthConfig } from "../src/auth/config.js";
import { ownerSessionCookie, signSession } from "../src/auth/session.js";
import { PrismaClient } from "../src/generated/prisma/client.js";

const databaseUrl = process.env.AUTH_TEST_DATABASE_URL;

test("only the owner can verify, replace, test and disconnect encrypted provider keys", {
  skip: databaseUrl ? false : "Set AUTH_TEST_DATABASE_URL to a migrated test database",
}, async (t) => {
  assert.ok(databaseUrl);
  const config = readAuthConfig({
    CLIENT_ID: "provider-test",
    CLIENT_SECRET: "test-only",
    GITHUB_OWNER_ID: String(randomInt(10_000_000, 99_999_999)),
    JWT_SECRET: "testing-only-provider-jwt-secret-for-devhive",
    DATABASE_URL: databaseUrl,
  });
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  const owner = await db.user.create({ data: { githubId: config.ownerGithubId, githubLogin: "provider-test" } });
  const other = await db.user.create({ data: { githubId: "1" + config.ownerGithubId, githubLogin: "other-provider-test" } });
  t.after(async () => {
    await db.user.deleteMany({ where: { id: { in: [owner.id, other.id] } } });
    await db.$disconnect();
  });
  async function cookieFor(userId: string) {
    const session = await db.ownerSession.create({ data: { userId, expiresAt: new Date(Date.now() + 60_000) } });
    return `${ownerSessionCookie(config)}=${signSession(config.jwtSecret, userId, session.id)}`;
  }
  const cookie = await cookieFor(owner.id);
  const deepseek = "https://api.deepseek.com/models";
  const openrouter = "https://openrouter.ai/api/v1/key";
  const key = "fake-private-deepseek-value";
  const calls: string[] = [];
  const race = new EventEmitter();
  const send: typeof fetch = async (url, init) => {
    const auth = new Headers(init?.headers).get("Authorization");
    calls.push(`${init?.method} ${url} ${auth} ${init?.redirect}`);
    if (auth === "Bearer invalid-key") return Response.json({ message: key }, { status: 401 });
    if (auth === "Bearer malformed") return Response.json({ message: key });
    if (auth === "Bearer offline") throw new Error(key);
    if (auth === "Bearer delayed-replacement") {
      race.emit("started");
      await once(race, "finish", { signal: AbortSignal.timeout(3_000) });
    }
    if (url === openrouter) return Response.json({ data: { label: "fake-private-openrouter-label" } });
    return Response.json({ object: "list", data: [{ id: "example-model" }] });
  };
  const server = createApp(db, config, undefined, undefined, undefined, undefined, send).listen(0, "127.0.0.1");
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const endpoint = `http://127.0.0.1:${address.port}/api/providers`;
  function request(path = "", method = "GET", body?: unknown, origin = config.webOrigin) {
    return fetch(endpoint + path, {
      method, headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
  }

  assert.equal((await fetch(endpoint)).status, 401);
  assert.equal((await fetch(endpoint, { headers: { Cookie: await cookieFor(other.id) } })).status, 401);
  assert.equal((await request("/deepseek", "PUT", { apiKey: key }, "https://example.com")).status, 403);
  assert.equal((await request("/unknown", "PUT", { apiKey: key })).status, 400);
  assert.equal((await request("/deepseek", "PUT", { apiKey: key, url: "https://example.com" })).status, 400);
  assert.equal((await request("/deepseek", "PUT", { apiKey: "bad\nkey" })).status, 400);
  assert.equal((await request("/deepseek/test", "POST")).status, 404);
  assert.equal((await request("/deepseek/test", "POST", { apiKey: key })).status, 400);
  assert.deepEqual(calls, []);

  const connected = await request("/deepseek", "PUT", { apiKey: key });
  assert.equal(connected.status, 200);
  const saved = await connected.json();
  assert.deepEqual(saved, { provider: "deepseek", verifiedAt: new Date(saved.verifiedAt).toISOString() });
  const where = { ownerId_provider: { ownerId: owner.id, provider: "deepseek" } };
  const { encryptedKey } = await db.providerConnection.findUniqueOrThrow({ where });
  assert.ok(!encryptedKey.includes(key));
  assert.equal((await request("/deepseek/test", "POST")).status, 200);
  assert.deepEqual(calls, Array(2).fill(`GET ${deepseek} Bearer ${key} error`));

  for (const [apiKey, status] of [["invalid-key", 422], ["offline", 502], ["malformed", 502]] as const) {
    const failed = await request("/deepseek", "PUT", { apiKey });
    assert.equal(failed.status, status);
    assert.ok(!(await failed.text()).includes(key));
  }
  assert.equal((await db.providerConnection.findUniqueOrThrow({ where })).encryptedKey, encryptedKey);
  assert.equal((await request("/openrouter", "PUT", { apiKey: "fake-router" })).status, 200);
  assert.equal(calls.at(-1), `GET ${openrouter} Bearer fake-router error`);
  const list = await request();
  assert.equal(list.headers.get("cache-control"), "no-store");
  const { providers } = await list.json();
  assert.deepEqual(providers.map(({ provider }: { provider: string }) => provider), ["deepseek", "openrouter"]);
  for (const entry of providers) assert.deepEqual(Object.keys(entry).sort(), ["provider", "verifiedAt"]);

  const before = calls.length;
  const routerKey = await db.providerConnection.findUniqueOrThrow({ where: { ownerId_provider: { ownerId: owner.id, provider: "openrouter" } } });
  await db.providerConnection.update({ where, data: { encryptedKey: routerKey.encryptedKey } });
  assert.equal((await request("/deepseek/test", "POST")).status, 409);
  assert.equal(calls.length, before);
  assert.equal((await request("/deepseek", "PUT", { apiKey: "new-key" })).status, 200);
  assert.equal((await request("/deepseek/test", "POST")).status, 200);
  assert.equal(calls.at(-1), `GET ${deepseek} Bearer new-key error`);
  assert.equal((await request("/deepseek", "DELETE", undefined, "https://example.com")).status, 403);

  const replacement = request("/deepseek", "PUT", { apiKey: "delayed-replacement" });
  await once(race, "started", { signal: AbortSignal.timeout(3_000) });
  assert.equal((await request("/deepseek", "DELETE")).status, 204);
  race.emit("finish");
  assert.equal((await replacement).status, 409);
  assert.equal((await request("/deepseek/test", "POST")).status, 404);
  assert.deepEqual((await (await request()).json()).providers, [providers[1]]);
});
