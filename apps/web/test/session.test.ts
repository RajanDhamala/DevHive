import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import { apiRequest, getOwner, queryClient, sessionKey, signOut } from "../src/api.ts";

const owner = { id: "owner", githubId: "1", githubLogin: "tester" };
const checkSession = () => queryClient.fetchQuery({
  queryKey: sessionKey,
  queryFn: ({ signal }) => getOwner(signal),
});

afterEach(() => queryClient.clear());

test("a missing or expired session resolves as signed out", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 401 }));
  queryClient.setQueryData(sessionKey, owner);
  assert.equal(await checkSession(), null);
  assert.equal(queryClient.getQueryData(sessionKey), null);
});

test("a failed session check remains retryable", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 502 }));
  await assert.rejects(checkSession(), { status: 502 });
  fetch.mock.mockImplementation(async () => Response.json({ user: owner }));
  assert.deepEqual(await checkSession(), owner);
});

test("a dashboard 401 clears the owner even during a session refresh", async (t) => {
  const refresh = Promise.withResolvers<Response>();
  t.mock.method(globalThis, "fetch", async (path: string) =>
    path === "/api/auth/me" ? refresh.promise : new Response(null, { status: 401 }));
  queryClient.setQueryData(sessionKey, owner);
  const pending = checkSession();
  assert.equal(queryClient.isFetching({ queryKey: sessionKey }), 1);
  await assert.rejects(apiRequest("/api/projects"), { status: 401 });
  refresh.resolve(Response.json({ user: owner }));
  await pending;
  assert.equal(queryClient.getQueryData(sessionKey), null);
});

for (const status of [403, 502]) {
  test(`a dashboard ${status} preserves the owner`, async (t) => {
    t.mock.method(globalThis, "fetch", async () => new Response(null, { status }));
    queryClient.setQueryData(sessionKey, owner);
    await assert.rejects(apiRequest("/api/projects"), { status });
    assert.deepEqual(queryClient.getQueryData(sessionKey), owner);
  });
}

test("signing out clears the cached owner", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  queryClient.setQueryData(sessionKey, owner);
  await signOut();
  assert.equal(queryClient.getQueryData(sessionKey), null);
});
