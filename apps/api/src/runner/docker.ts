import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { RunnerAction, RunnerStatus } from "./protocol.js";

const runFile = promisify(execFile);
const composeFile = fileURLToPath(new URL("../../../../compose.runner.yml", import.meta.url));
const composeArgs = [
  "--host", "unix:///var/run/docker.sock",
  "compose", "--env-file", "/dev/null", "--file", composeFile, "--project-name", "devhive-runner",
];
const commands = {
  start: ["up", "--wait", "--wait-timeout", "30", "--no-deps"],
  stop: ["stop", "--timeout", "10"],
  restart: ["restart", "--no-deps", "--timeout", "10"],
} satisfies Record<RunnerAction, string[]>;

function compose(args: readonly string[], timeout: number) {
  return runFile("docker", [...composeArgs, ...args, "runner"], {
    cwd: fileURLToPath(new URL("../../../../", import.meta.url)),
    env: { PATH: process.env.PATH, HOME: process.env.HOME, DOCKER_CONFIG: process.env.DOCKER_CONFIG },
    timeout,
    maxBuffer: 1024 * 1024,
  });
}

export async function readDockerStatus(): Promise<RunnerStatus> {
  const { stdout } = await compose(["ps", "--all", "--format", "{{.State}}:{{.Health}}"], 4_000);
  switch (stdout.trim()) {
    case "":
    case "created:":
    case "exited:":
    case "dead:":
      return { state: "stopped", message: null };
    case "running:healthy":
      return { state: "running", message: null };
    case "running:starting":
      return { state: "starting", message: null };
    case "running:unhealthy":
      return { state: "unhealthy", message: "The runner workspace check failed." };
    case "restarting:":
      return { state: "restarting", message: null };
    default:
      return { state: "unavailable", message: "Docker reported an unexpected runner state." };
  }
}

export async function runDockerAction(action: RunnerAction) {
  await compose(commands[action], action === "start" ? 180_000 : 30_000);
}
