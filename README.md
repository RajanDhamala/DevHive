# DevHive

Self-hosted orchestration for AI agents to plan projects, delegate work, and run supervised workflows.

**React · TypeScript · Express · PostgreSQL · Docker**

## Available today

- Owner sign-in with GitHub and a contribution calendar
- Projects linked to repositories and a task board with prerequisites
- Project pages with Markdown briefs, planner prompts, and editable roadmaps
- One-click roadmap drafts with your signed-in Codex or Claude Code CLI
- Editable execution plans with milestones, acceptance checks and proposed commits
- Project-scoped MCP connections for independent planners
- Encrypted DeepSeek and OpenRouter API key storage and connection checks
- Automatic public GitHub checkouts in the runner workspace
- Built-in and custom Markdown templates for agent instructions
- A shared Docker workspace with start, stop, and restart controls

## Run locally

Copy the two `.env.example` files to `.env` and configure GitHub OAuth. See [local setup](CONTRIBUTING.md#local-setup) for the required values.

```sh
make install
make db-up
make db-migrate
```

Run `make api` and `make web` in separate terminals, then open [DevHive](http://127.0.0.1:5173). On Linux, `make api` keeps the runner controls available. Start the Docker runner from **Overview → Runner → Start** or run `make worker`.

Once a project shows **Checkout ready**, choose Codex or Claude Code and click **Generate roadmap**. Use **Review draft** to accept or discard the proposal. See [planner setup](CONTRIBUTING.md#agents) for CLI requirements and the manual MCP workflow.

With a saved roadmap, choose **Generate execution plan** → **Review plan**. Edit the proposal and approve it to create pending tasks. **View tasks** opens the board for that project. Workers and GitHub publication remain separate from plan approval.
