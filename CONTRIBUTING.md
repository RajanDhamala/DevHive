# Contributing

## Local setup

Use Node.js 22.18+, 24 or 26, npm 10+, GNU Make, and Docker with Compose v2. Run Make commands from the repository root.

```sh
cp -n apps/web/.env.example apps/web/.env
cp -n apps/api/.env.example apps/api/.env
```

Create a GitHub OAuth App with callback `http://127.0.0.1:5173/api/auth/github/callback`. Set `CLIENT_ID`, `CLIENT_SECRET`, `GITHUB_CALLBACK_URL`, and your numeric `GITHUB_OWNER_ID` in `apps/api/.env`. Generate `JWT_SECRET` with `openssl rand -hex 32`. [GitHub OAuth App setup](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app)

```sh
make install
make db-up
make db-migrate
```

| Command | Purpose |
| --- | --- |
| `make web` | Vite at `http://127.0.0.1:5173` |
| `make api` | Express at `http://127.0.0.1:3000` |
| `make runner-helper` | Optional host controller for the Linux runner |
| `make db-down` | Stop local PostgreSQL and keep its volume |

Start the web and API commands in separate terminals. Vite proxies `/api` to `API_PROXY_TARGET`. If you change the PostgreSQL port, update both `POSTGRES_PORT` and `DATABASE_URL`. The default Compose database is for local development.

The contribution calendar uses the signed-in owner's GitHub credential. Reconnect GitHub from the dashboard if your session needs that access. `GITHUB_CONTRIBUTIONS_TOKEN` is an optional server-side override.

Set `GITHUB_REPOSITORY_TOKEN` in `apps/api/.env` to enable repository management. Use a fine-grained token from the configured personal GitHub account with access to the repositories you manage and **Administration: Read and write**. The dashboard uses this credential to create, rename, and delete destination repositories after owner confirmation. New repositories are private by default. [GitHub repository permissions](https://docs.github.com/en/rest/repos/repos)

The reference repository is the source for the runner checkout and planner review. Use **Repository settings** to create or link a separate destination repository for your changes. You can link a public repository you own before configuring a token.

### Runner

Run `make runner-helper` as the same Unix user that runs `make api`, with access to the local Docker daemon. Set `DEVHIVE_RUNNER_SOCKET` in both terminals to override `/tmp/devhive-runner-<uid>/control.sock`. Use an absolute path in a directory owned by that user with mode `0700`.

The Runner card on Overview controls the container. The `/workspace` volume keeps checkouts across restarts. Launch agents separately and check for active commands before confirming Stop or Restart.

New public GitHub projects queue a shallow checkout under `/workspace/projects/<project-id>`. The helper clones them when the runner is available. Use **Clone repository** for an existing project and **Retry checkout** after a failed clone. Open your agent in the workspace directory shown on the project page. Use your own checkout for private or other repositories.

## Verification

```sh
make typecheck
make build
make db-validate
```

Run `npm --prefix apps/api test`. Set `AUTH_TEST_DATABASE_URL` to a disposable PostgreSQL database with migrations applied for the integration tests. Include a migration with schema changes and verify concurrency-sensitive behavior against PostgreSQL.

Add dependencies from the corresponding app directory and update that app's lockfile. Keep real credentials in ignored local files and document placeholder values in `.env.example`. The API pins a patched Prisma CLI dependency through an npm override. Revisit it on Prisma upgrades. [Dependency advisory](https://github.com/advisories/GHSA-7589-6fvf-x4pw)
