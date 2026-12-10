# DevHive

Self-hosted orchestration for AI agents to plan projects, delegate work, and run supervised workflows.

**React · TypeScript · Express · PostgreSQL · Docker**

## Available today

- Owner sign-in with GitHub and a contribution calendar
- Projects linked to existing repositories and a manual task board
- Built-in and custom Markdown templates for agent instructions
- A shared Docker workspace with start, stop, and restart controls

**Next milestone** — a project roadmap submitted by a planner over MCP.

## Run locally

Copy the two `.env.example` files to `.env` and configure GitHub OAuth. See [local setup](CONTRIBUTING.md#local-setup) for the required values.

```sh
make install
make db-up
make db-migrate
```

Run `make api` and `make web` in separate terminals, then open [DevHive](http://127.0.0.1:5173). For runner controls, also run `make runner-helper`.
