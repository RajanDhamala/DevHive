import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { PrismaPg } from "@prisma/adapter-pg";
import { createApp } from "./app.js";
import { readAuthConfig } from "./auth/config.js";
import { PrismaClient } from "./generated/prisma/client.js";
import { createGitHubRepositories } from "./github/repositories.js";
import { createProjectCheckoutWorker } from "./projects/checkouts.js";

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

const server = app.listen(port, host, () => {
  checkouts.start();
  console.log(`DevHive API listening at http://${host}:${port}`);
});
server.once("close", checkouts.stop);
