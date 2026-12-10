import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { createApp } from "../src/app.js";
import { readAuthConfig } from "../src/auth/config.js";
import { ownerSessionCookie, signSession } from "../src/auth/session.js";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { getTemplate, maxTemplateBytes } from "../src/templates/service.js";

const databaseUrl = process.env.AUTH_TEST_DATABASE_URL;

test("template edits are owner-scoped, revision-checked and bounded in UTF-8 bytes", {
  skip: databaseUrl ? false : "Set AUTH_TEST_DATABASE_URL to a migrated test database",
}, async (t) => {
  assert.ok(databaseUrl);
  const config = readAuthConfig({
    CLIENT_ID: "template-test",
    CLIENT_SECRET: "template-test-secret",
    DATABASE_URL: databaseUrl,
    GITHUB_OWNER_ID: "123456987",
    JWT_SECRET: "testing-only-template-jwt-secret-devhive",
  });
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  t.after(() => db.$disconnect());

  const owner = await db.user.create({ data: { githubId: config.ownerGithubId, githubLogin: "template-owner" } });
  const other = await db.user.create({ data: { githubId: "123456986", githubLogin: "other-template-owner" } });
  async function cookieFor(userId: string) {
    const session = await db.ownerSession.create({ data: { userId, expiresAt: new Date(Date.now() + 60_000) } });
    return `${ownerSessionCookie(config)}=${signSession(config.jwtSecret, userId, session.id)}`;
  }
  const cookie = await cookieFor(owner.id);
  const otherCookie = await cookieFor(other.id);

  const server = createApp(db, config).listen(0, "127.0.0.1");
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const endpoint = `http://127.0.0.1:${address.port}/api/templates`;
  const key = "repository-walkthrough";
  const read = (path: string) => fetch(endpoint + path, { headers: { Cookie: cookie } });
  const post = (input: object, headers?: Record<string, string>) => fetch(endpoint, {
    method: "POST",
    headers: { Cookie: cookie, Origin: config.webOrigin, "Content-Type": "application/json", ...headers },
    body: JSON.stringify(input),
  });
  const put = (path: string, markdown: string, revision: string, headers?: Record<string, string>) => fetch(endpoint + path, {
    method: "PUT",
    headers: { Cookie: cookie, Origin: config.webOrigin, "Content-Type": "text/markdown; charset=utf-8", "If-Match": revision, ...headers },
    body: markdown,
  });

  assert.equal((await fetch(endpoint)).status, 401);
  const { templates } = await (await read("")).json();
  assert.equal(templates[0]?.id, "readme-project-summary");
  assert.ok(templates.every((template: object) => !("markdown" in template)));
  const readme = await read("/readme-project-summary");
  assert.equal(readme.status, 200);
  assert.match((await readme.json()).template.markdown, /### Return the summary in Markdown/);
  const initial = await read(`/${key}`);
  assert.equal(initial.headers.get("ETag"), '"0"');
  assert.match((await initial.json()).template.markdown, /^## Walk through the repository/);
  assert.equal((await read("/unknown")).status, 404);
  assert.equal((await put(`/${key}`, "# Private", '"0"', { Cookie: otherCookie })).status, 401);
  assert.equal((await put(`/${key}`, "# Wrong origin", '"0"', { Origin: "https://example.com" })).status, 403);
  assert.equal((await put(`/${key}`, "# No precondition", "")).status, 428);
  assert.equal((await put(`/${key}`, " ", '"0"')).status, 400);

  const first = await Promise.all([
    put(`/${key}`, "# First edit\n\n- Keep _Markdown_.\n", '"0"'),
    put(`/${key}`, "# Another first edit\n", '"0"'),
  ]);
  assert.deepEqual(first.map((response) => response.status).sort(), [200, 412]);
  const winner = first.find((response) => response.ok)!;
  assert.equal(winner.headers.get("ETag"), '"1"');
  const { template: saved } = await winner.json();
  assert.equal((await (await read(`/${key}`)).json()).template.markdown, saved.markdown);
  assert.match((await getTemplate(db, other.id, key))?.markdown ?? "", /^## Walk through the repository/);

  const revised = "# Updated instructions\n\n- `npm test`  \n- Review output.\n";
  assert.equal((await put(`/${key}`, revised, '"0"')).status, 412);
  const updated = await put(`/${key}`, revised, '"1"');
  assert.equal(updated.headers.get("ETag"), '"2"');
  assert.equal((await updated.json()).template.markdown, revised);

  const maxMarkdown = "é".repeat(maxTemplateBytes / 2);
  const tooLarge = await put("/change-review", maxMarkdown + "x", '"0"');
  assert.equal(tooLarge.status, 413);
  assert.deepEqual(await tooLarge.json(), { error: "Markdown is limited to 4 MiB." });
  const exactLimit = await put("/change-review", maxMarkdown, '"0"');
  assert.equal(exactLimit.status, 200);
  assert.equal(Buffer.byteLength((await exactLimit.json()).template.markdown), maxTemplateBytes);

  const customInput = { name: "  Release notes  ", description: "  Summarize changes  ", markdown: "# Release notes\n\n- Describe the change.\n" };
  assert.equal((await post(customInput, { Cookie: otherCookie })).status, 401);
  assert.equal((await post(customInput, { Origin: "https://example.com" })).status, 403);
  assert.equal((await post({ ...customInput, name: " " })).status, 400);
  const created = await post(customInput);
  assert.equal(created.status, 201);
  assert.equal(created.headers.get("ETag"), '"1"');
  const { template: custom } = await created.json();
  assert.deepEqual(custom, { id: custom.id, name: "Release notes", description: "Summarize changes", markdown: customInput.markdown, revision: 1 });
  assert.equal(created.headers.get("location"), `/api/templates/${custom.id}`);
  assert.equal((await (await read(`/${custom.id}`)).json()).template.markdown, customInput.markdown);
  assert.equal(await getTemplate(db, other.id, custom.id), null);

  const { templates: listed } = await (await read("")).json();
  assert.deepEqual(listed.find(({ id }: { id: string }) => id === custom.id), { id: custom.id, name: custom.name, description: custom.description });
  assert.equal(listed.filter(({ id }: { id: string }) => id === key).length, 1);
  assert.equal((await put(`/${custom.id}`, revised, '"0"')).status, 412);
  const customUpdate = await put(`/${custom.id}`, revised, '"1"');
  assert.deepEqual((await customUpdate.json()).template, { ...custom, markdown: revised, revision: 2 });
});
