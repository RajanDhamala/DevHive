import cookieParser from "cookie-parser";
import express, { type ErrorRequestHandler } from "express";
import { createAgentsRouter } from "./agents/routes.js";
import type { AuthConfig } from "./auth/config.js";
import { githubAuthenticator } from "./auth/github.js";
import { requireOwner } from "./auth/owner.js";
import { createAuthRouter } from "./auth/routes.js";
import type { PrismaClient } from "./generated/prisma/client.js";
import { createContributionsRouter } from "./github/contributions.js";
import type { GitHubRepositories } from "./github/repositories.js";
import { createMcpRouter } from "./mcp/routes.js";
import { createProjectsRouter } from "./projects/routes.js";
import { createProvidersRouter } from "./providers/routes.js";
import { createRunnerRouter } from "./runner/routes.js";
import { createTasksRouter } from "./tasks/routes.js";
import { createTemplatesRouter } from "./templates/routes.js";

export function createApp(
  db: PrismaClient,
  config: AuthConfig,
  authenticateGitHub = githubAuthenticator(config),
  contributionsToken?: string,
  wakeProjectCheckouts: () => void = () => {},
  githubRepositories?: GitHubRepositories,
  providerFetch?: typeof fetch,
) {
  const app = express();
  app.disable("x-powered-by");
  app.use("/mcp", createMcpRouter(db, config));
  app.use(cookieParser());
  app.use("/api/runner", createRunnerRouter(db, config));
  app.use("/api/templates", createTemplatesRouter(db, config));
  app.use("/api/agents", requireOwner(db, config), express.json({ limit: "4kb" }), createAgentsRouter(db));
  app.use("/api/providers", requireOwner(db, config), express.json({ limit: "8kb" }), createProvidersRouter(db, config, providerFetch));
  app.use(express.json());
  app.use("/api/auth", createAuthRouter(db, config, authenticateGitHub));
  app.use("/api/github", createContributionsRouter(db, config, contributionsToken));
  app.use("/api/projects", createProjectsRouter(db, config, wakeProjectCheckouts, githubRepositories));
  app.use("/api/tasks", createTasksRouter(db, config));

  const handleError: ErrorRequestHandler = (_error, _req, res, _next) => {
    console.error("DevHive could not complete an API request");
    res.set("Cache-Control", "no-store").status(500).json({ error: "Request failed" });
  };
  app.use(handleError);
  return app;
}
