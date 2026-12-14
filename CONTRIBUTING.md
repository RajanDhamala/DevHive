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
| `make api` | Express at `http://127.0.0.1:3000` and the local Linux runner controller |
| `make worker` | Start the Docker runner from the terminal |
| `make runner-helper` | Run the controller separately without starting the runner |
| `make db-down` | Stop local PostgreSQL and keep its volume |

Start the web and API commands in separate terminals. Vite proxies `/api` to `API_PROXY_TARGET`. If you change the PostgreSQL port, update both `POSTGRES_PORT` and `DATABASE_URL`. The default Compose database is for local development.

The contribution calendar uses the signed-in owner's GitHub credential. Reconnect GitHub from the dashboard if your session needs that access. `GITHUB_CONTRIBUTIONS_TOKEN` is an optional server-side override.

Set `GITHUB_REPOSITORY_TOKEN` in `apps/api/.env` to enable repository management. Use a fine-grained token from the configured personal GitHub account with access to the repositories you manage and **Administration: Read and write**. The dashboard uses this credential to create, rename, and delete destination repositories after owner confirmation. New repositories are private by default. [GitHub repository permissions](https://docs.github.com/en/rest/repos/repos)

The reference repository is the source for the runner checkout and planner review. Use **Repository settings** to create or link a separate destination repository for your changes. You can link a public repository you own before configuring a token.

### Runner

On Linux, `make api` connects to the local runner helper at `/tmp/devhive-runner-<uid>/control.sock` and starts it if missing. The helper needs access to the local Docker daemon. Stopping the API closes the helper it started and leaves the container running. To start the container from a terminal, `make worker` uses the existing helper or runs one in the foreground.

For a custom socket or a production API, run `make runner-helper` separately as the same Unix user. Set `DEVHIVE_RUNNER_SOCKET` in both terminals to override the default socket. Use an absolute path in a directory owned by that user with mode `0700`.

The Runner card on Overview controls the container. The `/workspace` volume keeps checkouts across restarts. Launch agents separately and check for active commands before confirming Stop or Restart.

New public GitHub projects queue a shallow checkout under `/workspace/projects/<project-id>`. The helper clones them when the runner is available. Use **Clone repository** for an existing project and **Retry checkout** after a failed clone. Open your agent in the workspace directory shown on the project page. Use your own checkout for private or other repositories.

### Agents

#### Generate a roadmap from the dashboard

On the Linux host, sign in with ChatGPT using `codex login` or with your Claude subscription using `claude auth login` as the user running the helper. That CLI must be on the helper’s PATH. Open a project with **Checkout ready**, choose a planner and click **Generate roadmap**. You can close the page and return to **Review draft**. Only **Accept draft** updates the saved roadmap.

The helper runs [Codex exec](https://developers.openai.com/codex/noninteractive/) or [Claude Code in print mode](https://code.claude.com/docs/en/cli-reference) in a temporary directory. Generation uses that CLI’s account and usage allowance. It needs no DevHive MCP token or model provider key. The CLI receives the project name, brief, saved roadmap and selected excerpts from the local GitHub checkout. Keep sensitive data out of those inputs.

The helper reads the existing runner container even when stopped. It checks the checkout origin and reads up to 64,000 characters from selected text files. For large repos, private repos or a full interactive review, use the manual handoff below. One local generation can run at a time. If the API stops mid-run, the request becomes retryable after five minutes.

#### Turn a saved roadmap into tasks

Open the project, select Codex or Claude Code and click **Generate execution plan**. The local planner uses your signed-in CLI, the project name, the brief and the saved roadmap. This step works without a checkout. Generation shares the local planner slot with roadmap drafting.

Use **Review plan** to check the milestones and up to 24 ordered tasks. Each task includes priority, acceptance checks, prerequisites and one suggested commit message. Edit tasks, add new ones or remove tasks with no dependents. **Apply changes** updates the open proposal. **Save draft** persists those edits for later review.

**Approve & create tasks** saves the reviewed plan and creates its pending tasks together. This leaves GitHub untouched and starts no workers. Use **View tasks** to track the project. Complete prerequisites before starting or completing a dependent task.

Only one plan can be approved per roadmap revision. Discard an outdated draft before generating a replacement. A new roadmap revision keeps tasks from earlier revisions, so check for overlap before approving another plan.

#### Connect an independent MCP planner

Use **Agents → New agent** or **Connect MCP planner** on a project page. Choose one project and client per token. Copy the token once and keep it in a secret manager. DevHive stores only its hash. If you lose it, revoke the agent and create a replacement.

Run the client on the same host as the API. In Bash or Zsh, set the token in the shell that will launch the client. Paste it at the hidden input prompt.

```sh
printf 'DevHive token> ' && read -rs DEVHIVE_MCP_TOKEN && export DEVHIVE_MCP_TOKEN && printf '\n'
```

For [Codex](https://developers.openai.com/codex/mcp/), register the server once. The **Setup** dialog shows the URL for your API port.

```sh
codex mcp add devhive --url http://127.0.0.1:3000/mcp --bearer-token-env-var DEVHIVE_MCP_TOKEN
```

For [Claude Code](https://code.claude.com/docs/en/mcp#environment-variable-expansion-in-mcpjson), merge the following entry into a trusted checkout’s `.mcp.json`. Keep the variable reference literal. Review any existing server entries before enabling them.

```json
{
  "mcpServers": {
    "devhive": {
      "type": "http",
      "url": "http://127.0.0.1:3000/mcp",
      "headers": { "Authorization": "Bearer ${DEVHIVE_MCP_TOKEN}" }
    }
  }
}
```

Launch the client with its own sign-in. Ask it to call `get_project` and verify the project ID. The tool returns the brief, repository links, checkout information, saved roadmap and revision. The client needs its own readable checkout. A runner path is only usable where that workspace is mounted.

Use **Copy planner prompt** on the project page. The planner can call `submit_roadmap` with `markdown` (up to 16,000 characters) and `revision` from `get_project.roadmapRevision`. One proposal can wait for review per project. Choose **Review draft** to compare, accept or discard it. After a manual edit, discard an outdated draft and request a new one. Revoking a planner removes access immediately and keeps submitted drafts for review. Neither tool grants GitHub access or runs commands.

#### Optional model providers

Use **Agents → Model providers** to verify, replace, test or disconnect keys. The server checks [DeepSeek models](https://api-docs.deepseek.com/api/list-models/) or [OpenRouter key metadata](https://openrouter.ai/docs/api/api-reference/api-keys/get-current-api-key). Verification sends no project data or inference prompts. Keys are encrypted in PostgreSQL with a per-owner, per-provider key derived from `JWT_SECRET`. Reconnect after rotating that secret. Disconnecting removes the local credential and leaves the provider key active.

The dashboard uses the browser clock to show [DeepSeek API prices](https://api-docs.deepseek.com/quick_start/pricing/) in Nepal time. Update the rates, UTC windows and Chinese holiday dates in `apps/web/src/agents/deepseekRates.ts` when the schedule changes. The calendar covers 2026 and 2027. The display works without a key.

## Verification

```sh
make typecheck
make build
npm --prefix apps/web test
make db-validate
```

Run `npm --prefix apps/api test`. Set `AUTH_TEST_DATABASE_URL` to a disposable PostgreSQL database with migrations applied for the integration tests. Include a migration with schema changes and verify concurrency-sensitive behavior against PostgreSQL.

Add dependencies from the corresponding app directory and update that app's lockfile. Keep real credentials in ignored local files and document placeholder values in `.env.example`. The API pins a patched Prisma CLI dependency through an npm override. Revisit it on Prisma upgrades. [Dependency advisory](https://github.com/advisories/GHSA-7589-6fvf-x4pw)
