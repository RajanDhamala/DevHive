import { request, type IncomingMessage } from "node:http";
import { watchEventStream } from "./events.js";
import { plannerReply, runnerError, runnerStatus, type PlannerReply, type PlannerRequest, type RunnerAction, type RunnerCheckout, type RunnerStatus } from "./protocol.js";

type RunnerReply = { code: 200 | 202; body: RunnerStatus } | { code: 409 | 503; body: { error: string } };

async function readReply(response: IncomingMessage, limit: number) {
  let body = "";
  response.setEncoding("utf8");
  for await (const chunk of response) {
    body += chunk;
    if (body.length > limit) throw new Error("Runner helper response exceeded its size limit.");
  }
  const data: unknown = JSON.parse(body);
  return { code: response.statusCode, data };
}

function requestRunner(socketPath: string, action: "status" | RunnerAction | "checkout" | "plan", timeout: number, body?: string) {
  return new Promise<Awaited<ReturnType<typeof readReply>>>((resolve, reject) => {
    const req = request({
      socketPath,
      path: `/${action}`,
      method: action === "status" ? "GET" : "POST",
      headers: body ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } : undefined,
      signal: AbortSignal.timeout(timeout),
    }, (res) => {
      void readReply(res, action === "plan" ? 128 * 1024 : 4096).then(resolve, reject);
    });
    req.once("error", reject);
    req.end(body);
  });
}

export async function requestPlan(socketPath: string, plan: PlannerRequest): Promise<PlannerReply> {
  try {
    const { code, data } = await requestRunner(socketPath, "plan", 285_000, JSON.stringify(plan));
    if (code === 200) return plannerReply.parse(data);
  } catch {
    // Don't send subprocess output or socket errors to the dashboard.
  }
  return { failure: "unavailable" };
}

export async function contactRunner(socketPath: string, action: "status" | RunnerAction): Promise<RunnerReply> {
  try {
    const { code, data } = await requestRunner(socketPath, action, 6_000);
    if (code === 200 || code === 202) return { code, body: runnerStatus.parse(data) };
    if (code === 409) return { code, body: runnerError.parse(data) };
    throw new Error("Unexpected response from the runner helper.");
  } catch {
    return { code: 503, body: { error: "Runner controls unavailable. Check the local runner helper." } };
  }
}

export function watchRunnerAvailability(socketPath: string, wake: () => void, onUnavailable?: () => void) {
  return watchEventStream({ socketPath, path: "/checkout-events" }, wake, (line) => {
    if (line === "available") wake();
  }, onUnavailable);
}

export async function requestRunnerCheckout(socketPath: string, checkout: RunnerCheckout): Promise<"ready" | "queued" | "failed" | "interrupted"> {
  try {
    const { code } = await requestRunner(socketPath, "checkout", 85_000, JSON.stringify(checkout));
    if (code === 200) return "ready";
    if (code === 409) return "queued";
    if (code === 400 || code === 422) return "failed";
  } catch {
    return "interrupted";
  }
  return "interrupted";
}
