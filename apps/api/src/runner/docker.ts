import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { projectWorkspacePath } from "../projects/repository.js";
import { watchEventStream } from "./events.js";
import type { RunnerAction, RunnerCheckout, RunnerPlan, RunnerStatus } from "./protocol.js";
import { readSnapshot } from "./snapshot.js";

const runFile = promisify(execFile);
const dockerSocket = "/var/run/docker.sock";
const composeProject = "devhive-runner";
const composeFile = fileURLToPath(new URL("../../../../compose.runner.yml", import.meta.url));
const composeArgs = [
  "--host", `unix://${dockerSocket}`,
  "compose", "--env-file", "/dev/null", "--file", composeFile, "--project-name", composeProject,
];
const commands = {
  start: ["up", "--wait", "--wait-timeout", "30", "--no-deps"],
  stop: ["stop", "--timeout", "10"],
  restart: ["restart", "--no-deps", "--timeout", "10"],
} satisfies Record<RunnerAction, string[]>;

function compose(args: readonly string[], timeout: number) {
  return runFile("docker", [...composeArgs, ...args], {
    cwd: fileURLToPath(new URL("../../../../", import.meta.url)),
    env: { PATH: process.env.PATH, HOME: process.env.HOME, DOCKER_CONFIG: process.env.DOCKER_CONFIG },
    timeout,
    maxBuffer: 1024 * 1024,
  });
}

export async function readDockerStatus(): Promise<RunnerStatus> {
  const { stdout } = await compose(["ps", "--all", "--format", "{{.State}}:{{.Health}}", "runner"], 4_000);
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

export function watchDockerRunnerAvailability(wake: () => void) {
  const filters = new URLSearchParams({ filters: JSON.stringify({
    type: ["container"],
    label: [`com.docker.compose.project=${composeProject}`, "com.docker.compose.service=runner"],
    event: ["health_status: healthy", "unpause"],
  }) });
  return watchEventStream({ socketPath: dockerSocket, path: `/events?${filters}` }, wake, wake);
}

export async function runDockerAction(action: RunnerAction) {
  await compose([...commands[action], "runner"], action === "start" ? 180_000 : 30_000);
}

export async function runnerSnapshot(plan: RunnerPlan) {
  const container = (await compose(["ps", "--all", "--quiet", "runner"], 4000)).stdout.trim();
  if (!/^[a-f0-9]{12,64}$/.test(container)) throw new Error("Missing runner");
  const copy = spawn("docker", [
    "--host", `unix://${dockerSocket}`, "cp", container + ":" + projectWorkspacePath(plan.id), "-",
  ], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, DOCKER_CONFIG: process.env.DOCKER_CONFIG },
    stdio: ["ignore", "pipe", "ignore"], timeout: 20_000,
  });
  try {
    const [snapshot, [code]] = await Promise.all([readSnapshot(copy.stdout, plan), once(copy, "close")]);
    if (code !== 0) throw new Error("Could not read runner");
    return snapshot;
  } finally {
    if (copy.exitCode === null) copy.kill();
  }
}

export async function cloneRunnerRepository({ id, repositoryUrl, previousCheckoutUrl }: RunnerCheckout) {
  const source = await readFile(new URL("../../../../runner/checkout.cjs", import.meta.url), "utf8");
  await compose(["exec", "-T", "runner", "node", "-e", source, id.toLowerCase(), repositoryUrl, previousCheckoutUrl ?? ""], 75_000);
}
