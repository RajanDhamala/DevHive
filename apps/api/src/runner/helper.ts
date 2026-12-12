import { once } from "node:events";
import { lstat, mkdir, unlink } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createConnection } from "node:net";
import { dirname, isAbsolute } from "node:path";
import { contactRunner } from "./client.js";
import { cloneRunnerRepository, readDockerStatus, runDockerAction, watchDockerRunnerAvailability } from "./docker.js";
import { planWithHarness } from "./planner.js";
import { runnerActions, runnerCheckout, runnerPlan, runnerSocketPath, type PlannerReply, type RunnerAction, type RunnerStatus } from "./protocol.js";

const transition = { start: "starting", stop: "stopping", restart: "restarting" } as const;

function reply(res: ServerResponse, status: number, value: RunnerStatus | PlannerReply | { error: string } | { ready: true }) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(value));
}

async function prepareSocket(path: string) {
  const directory = dirname(path);
  if (!isAbsolute(path)) throw new Error("The runner socket path must be absolute.");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const parent = await lstat(directory);
  if (!parent.isDirectory() || parent.uid !== process.getuid?.() || (parent.mode & 0o077) !== 0) {
    throw new Error("The runner socket directory must be private and owned by the helper user.");
  }

  const existing = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!existing) return true;
  if (!existing.isSocket() || existing.uid !== parent.uid) throw new Error("The runner socket path is already occupied.");

  const listening = await new Promise<boolean>((resolve, reject) => {
    const connection = createConnection(path);
    connection.once("connect", () => {
      connection.destroy();
      resolve(true);
    });
    connection.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "ECONNREFUSED") resolve(false);
      else reject(error);
    });
  });
  if (listening) return false;
  await unlink(path);
  return true;
}

let pending: RunnerAction | undefined;
let checkoutInProgress = false;
let lastError: string | null = null;
const availabilityStreams = new Set<ServerResponse>();

function notifyAvailability() {
  for (const stream of availabilityStreams) {
    if (!stream.writableNeedDrain) stream.write("available\n");
  }
}

function beginAction(action: RunnerAction) {
  pending = action;
  lastError = null;
  void applyAction(action);
}

async function applyAction(action: RunnerAction) {
  try {
    const { state } = await readDockerStatus();
    if (action === "start" && state === "running") return;
    if (action === "stop" && state === "stopped") return;
    if (action === "restart" && state === "stopped") {
      lastError = "Start the runner before restarting it.";
      return;
    }
    if (state === "unavailable" || state === "restarting" || state === "starting") {
      lastError = "Wait until the runner has a stable Docker state before trying again.";
      return;
    }
    await runDockerAction(action);
  } catch {
    lastError = `Docker could not ${action} the runner. Check Docker and try again.`;
    console.error(`DevHive runner ${action} failed`);
  } finally {
    pending = undefined;
    notifyAvailability();
  }
}

async function sendStatus(res: ServerResponse) {
  if (pending) {
    reply(res, 200, { state: transition[pending], message: null });
    return;
  }
  try {
    const status = await readDockerStatus();
    reply(res, 200, pending ? { state: transition[pending], message: null } : { ...status, message: lastError ?? status.message });
  } catch {
    reply(res, 200, pending ? { state: transition[pending], message: null } : { state: "unavailable", message: "The runner helper could not read local Docker status." });
  }
}

async function readBody(req: IncomingMessage, limit: number): Promise<unknown> {
  try {
    const length = Number(req.headers["content-length"] ?? 0);
    if (req.headers["transfer-encoding"] || length < 1 || length > limit) return null;
    let body = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      body += chunk;
      if (body.length > limit) return null;
    }
    return JSON.parse(body);
  } catch {
    return null;
  }
}

let planning = false;

async function handlePlan(req: IncomingMessage, res: ServerResponse) {
  const input = runnerPlan.safeParse(await readBody(req, 192 * 1024));
  if (!input.success) return reply(res, 400, { error: "Invalid roadmap request." });
  if (planning) return reply(res, 200, { failure: "busy" });
  planning = true;
  try {
    reply(res, 200, await planWithHarness(input.data));
  } catch {
    reply(res, 200, { failure: "failed" });
  } finally {
    planning = false;
  }
}

async function handleCheckout(req: IncomingMessage, res: ServerResponse) {
  if (pending || checkoutInProgress) {
    reply(res, 409, { error: "The runner is busy." });
    return;
  }
  checkoutInProgress = true;
  try {
    const checkout = runnerCheckout.safeParse(await readBody(req, 1024));
    if (!checkout.success) {
      reply(res, 400, { error: "Invalid project checkout." });
      return;
    }
    if ((await readDockerStatus()).state !== "running") {
      reply(res, 409, { error: "The runner is not ready." });
      return;
    }
    try {
      await cloneRunnerRepository(checkout.data);
    } catch {
      reply(res, 422, { error: "The repository checkout did not complete." });
      return;
    }
    reply(res, 200, { ready: true });
  } catch {
    reply(res, 503, { error: "Runner checkout is unavailable." });
  } finally {
    checkoutInProgress = false;
    notifyAvailability();
  }
}

function handleRequest(req: IncomingMessage, res: ServerResponse) {
  if (req.method === "POST" && req.url === "/plan") {
    void handlePlan(req, res);
    return;
  }
  if (req.method === "GET" && req.url === "/status") {
    void sendStatus(res);
    return;
  }
  if (req.method === "POST" && req.url === "/checkout") {
    void handleCheckout(req, res);
    return;
  }
  if (req.method === "GET" && req.url === "/checkout-events") {
    res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
    res.flushHeaders();
    availabilityStreams.add(res);
    res.once("close", () => availabilityStreams.delete(res));
    return;
  }

  const action = runnerActions.find((entry) => req.method === "POST" && req.url === `/${entry}`);
  if (!action) {
    reply(res, 404, { error: "Runner operation not found." });
    return;
  }
  if (req.headers["transfer-encoding"] || Number(req.headers["content-length"] ?? 0) > 0) {
    reply(res, 400, { error: "Runner actions take no parameters." });
    return;
  }
  if (pending || checkoutInProgress) {
    reply(res, 409, { error: "Another runner action is already in progress." });
    return;
  }

  beginAction(action);
  reply(res, 202, { state: transition[action], message: null });
}

const socket = runnerSocketPath();
const start = process.argv.includes("--start");
process.umask(0o077);
if (await prepareSocket(socket)) {
  const server = createServer(handleRequest);
  server.listen(socket);
  await once(server, "listening");
  const stopWatchingDocker = watchDockerRunnerAvailability(notifyAvailability);
  console.log(`DevHive runner helper listening at ${socket}`);
  if (start) beginAction("start");

  function close() {
    stopWatchingDocker();
    for (const stream of availabilityStreams) stream.end();
    server.close();
  }

  process.once("SIGINT", close);
  process.once("SIGTERM", close);
  if (process.connected) {
    process.once("disconnect", close);
    // The parent's IPC channel must not keep a stopped helper alive.
    process.channel?.unref();
  }
} else if (start) {
  const result = await contactRunner(socket, "start");
  if (result.code !== 202) throw new Error("The existing runner helper could not accept the start request.");
  console.log("Start requested through the running DevHive helper.");
} else {
  console.log("The DevHive runner helper is already listening.");
}
