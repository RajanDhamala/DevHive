import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { PrismaPg } from "@prisma/adapter-pg";
import { createApp } from "./app.js";
import { readAuthConfig } from "./auth/config.js";
import { PrismaClient } from "./generated/prisma/client.js";

const envFile = new URL("../.env", import.meta.url);

if (existsSync(envFile)) {
  loadEnvFile(envFile);
}

const host = "127.0.0.1";
const port = Number(process.env.API_PORT ?? 3000);
const config = readAuthConfig(process.env);
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: config.databaseUrl }) });
const app = createApp(db, config, undefined, process.env.GITHUB_CONTRIBUTIONS_TOKEN);

app.listen(port, host, () => {
  console.log(`DevHive API listening at http://${host}:${port}`);
});
