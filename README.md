# DevHive

Self-hosted orchestration for AI agents to plan projects, delegate work, and run supervised workflows.

The API stores projects, tasks, and reusable Markdown templates in PostgreSQL. Owner access uses GitHub OAuth.

## Local API

Copy `apps/api/.env.example` to `apps/api/.env` and fill in the GitHub OAuth and session settings.

```sh
make install
make db-up
make db-migrate
make api
```

The API listens at `http://127.0.0.1:3000` by default. Run `make help` for the available commands.
