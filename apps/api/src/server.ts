import { fork, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { PrismaPg } from "@prisma/adapter-pg";
import { createApp } from "./app.js";
import { readAuthConfig } from "./auth/config.js";
import { PrismaClient } from "./generated/prisma/client.js";
import { createGitHubRepositories } from "./github/repositories.js";
import { createProjectCheckoutWorker } from "./projects/checkouts.js";
import { runnerSocketPath } from "./runner/protocol.js";

const envFile = new URL("../.env", import.meta.url);

if (existsSync(envFile)) {
  loadEnvFile(envFile);
}

const host = "127.0.0.1";
const port = Number(process.env.API_PORT ?? 3000);
const config = readAuthConfig(process.env);
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: config.databaseUrl }) });
const checkouts = createProjectCheckoutWorker(db, config.ownerGithubId);
const repositoryToken = process.env.GITHUB_REPOSITORY_TOKEN?.trim();
const githubRepositories = repositoryToken ? createGitHubRepositories(repositoryToken) : undefined;
const app = createApp(db, config, undefined, process.env.GITHUB_CONTRIBUTIONS_TOKEN, checkouts.wake, githubRepositories);

// Only local development owns the default helper. An explicit socket is managed separately.
const manageHelper = process.platform === "linux" && process.env.npm_lifecycle_event === "dev" && !process.env.DEVHIVE_RUNNER_SOCKET;
let helper: ChildProcess | undefined;

function startLocalHelper() {
  if (helper) return;
  const { PATH, HOME, DOCKER_CONFIG } = process.env;
  helper = fork(new URL("./runner/helper.ts", import.meta.url), {
    execArgv: ["--import", "tsx"],
    env: { PATH, HOME, DOCKER_CONFIG, DEVHIVE_RUNNER_SOCKET: runnerSocketPath() },
  });
  helper.once("error", () => console.error("Could not launch the local runner helper."));
  helper.once("close", () => { helper = undefined; });
}

const server = app.listen(port, host, () => {
  checkouts.start(manageHelper ? startLocalHelper : undefined);
  console.log(`DevHive API listening at http://${host}:${port}`);
});
server.once("close", () => {
  checkouts.stop();
  helper?.kill();
});
