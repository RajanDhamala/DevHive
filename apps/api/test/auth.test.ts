import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { createApp } from "../src/app.js";
import { readAuthConfig } from "../src/auth/config.js";
import { decryptGitHubToken } from "../src/auth/github-token.js";
import { PrismaClient } from "../src/generated/prisma/client.js";

const databaseUrl = process.env.AUTH_TEST_DATABASE_URL;

test("GitHub login registers one owner, checks state and revokes JWT sessions", {
  skip: databaseUrl ? false : "Set AUTH_TEST_DATABASE_URL to a migrated test database",
}, async (t) => {
  assert.ok(databaseUrl);
  const config = readAuthConfig({
    CLIENT_ID: "test-app",
    CLIENT_SECRET: "test-app-secret",
    DATABASE_URL: databaseUrl,
    GITHUB_OWNER_ID: "123456",
    JWT_SECRET: "testing-only-jwt-secret-for-devhive",
  });
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  t.after(() => db.$disconnect());

  const challenges = new Map<string, string>();
  const fixtureToken = "fixture-read-only-token";
  let exchanges = 0;
  const app = createApp(db, config, async (code, verifier) => {
    exchanges++;
    assert.equal(createHash("sha256").update(verifier).digest("base64url"), challenges.get(code));
    return {
      githubId: code === "other-account" ? "654321" : config.ownerGithubId,
      githubLogin: code === "returning-owner" ? "renamed-owner" : "owner",
      contributionAccess: code === "returning-owner" ? { token: fixtureToken } : undefined,
    };
  });

  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await once(server, "listening");

  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api/auth`;

  function send(path: string, options: RequestInit = {}) {
    return fetch(base + path, { redirect: "manual", ...options });
  }

  function readCookie(response: Response, name: string) {
    const cookie = response.headers.getSetCookie().find((value) => value.startsWith(name + "="));
    assert.ok(cookie);
    assert.match(cookie, /; HttpOnly/);
    assert.match(cookie, /; SameSite=Lax/);
    return cookie.split(";")[0];
  }

  async function start(code: string) {
    const response = await send("/github");
    assert.equal(response.status, 302);
    const github = new URL(response.headers.get("location")!);
    assert.equal(github.origin, "https://github.com");
    assert.equal(github.searchParams.get("code_challenge_method"), "S256");
    assert.equal(github.searchParams.get("scope"), "read:user");
    challenges.set(code, github.searchParams.get("code_challenge")!);
    return {
      path: `/github/callback?${new URLSearchParams({ code, state: github.searchParams.get("state")! })}`,
      headers: { Cookie: readCookie(response, "devhive_github_login") },
    };
  }

  assert.equal((await send("/me")).status, 401);
  const contributions = (query = "", cookie?: string) =>
    fetch(`http://127.0.0.1:${address.port}/api/github/contributions${query}`, {
      headers: cookie ? { Cookie: cookie } : {},
    });
  assert.equal((await contributions()).status, 401);
  const other = await start("other-account");
  const denied = await send(other.path, { headers: other.headers });
  assert.equal(denied.headers.get("location"), `${config.webOrigin}/?auth=owner-required`);
  assert.equal(await db.user.count({ where: { githubId: "654321" } }), 0);

  const first = await start("first-owner");
  const mismatched = await send("/github/callback?code=first-owner&state=" + "A".repeat(43), {
    headers: first.headers,
  });
  assert.match(mismatched.headers.get("location") ?? "", /invalid-callback$/);
  assert.equal(exchanges, 1);
  assert.equal((await send(first.path)).headers.get("location"), `${config.webOrigin}/?auth=invalid-callback`);

  const callbacks = await Promise.all([
    send(first.path, { headers: first.headers }),
    send(first.path, { headers: first.headers }),
  ]);
  const signedIn = callbacks.filter((response) => response.headers.get("location") === `${config.webOrigin}/`);
  assert.equal(signedIn.length, 1);
  assert.equal(exchanges, 2);
  const firstSession = readCookie(signedIn[0], "devhive_session");
  assert.equal((await send("/me", { headers: { Cookie: firstSession } })).status, 200);
  assert.equal((await contributions("?range=invalid", firstSession)).status, 400);
  assert.equal((await contributions("?timeZone=Invalid/Zone", firstSession)).status, 400);
  const unconfigured = await contributions("?range=year", firstSession);
  assert.equal(unconfigured.status, 200);
  assert.deepEqual(await unconfigured.json(), { status: "reauth-required" });

  const returning = await start("returning-owner");
  const subsequent = await send(returning.path, {
    headers: { Cookie: `${returning.headers.Cookie}; ${firstSession}` },
  });
  const currentSession = readCookie(subsequent, "devhive_session");
  assert.equal(await db.user.count({ where: { githubId: config.ownerGithubId } }), 1);
  assert.equal((await send("/me", { headers: { Cookie: firstSession } })).status, 401);
  const current = await send("/me", { headers: { Cookie: currentSession } });
  const account = await current.json();
  assert.equal(account.user.githubLogin, "renamed-owner");
  assert.doesNotMatch(JSON.stringify(account), /fixture-read-only-token|encryptedGitHubToken/);
  const stored = await db.ownerSession.findFirstOrThrow({
    where: { user: { githubId: config.ownerGithubId } },
  });
  assert.ok(stored.encryptedGitHubToken);
  assert.notEqual(stored.encryptedGitHubToken, fixtureToken);
  assert.equal(decryptGitHubToken(config.jwtSecret, stored.id, stored.encryptedGitHubToken), fixtureToken);
  assert.equal(decryptGitHubToken(config.jwtSecret, "different-session", stored.encryptedGitHubToken), undefined);
  assert.equal((await send("/me", { headers: { Cookie: currentSession + "tamper" } })).status, 401);

  const forgedLogout = await send("/logout", {
    method: "POST",
    headers: { Cookie: currentSession, Origin: "https://example.com" },
  });
  assert.equal(forgedLogout.status, 403);
  assert.equal((await send("/me", { headers: { Cookie: currentSession } })).status, 200);
  const logout = await send("/logout", {
    method: "POST",
    headers: { Cookie: currentSession, Origin: config.webOrigin },
  });
  assert.equal(logout.status, 204);
  assert.equal((await send("/me", { headers: { Cookie: currentSession } })).status, 401);
});
