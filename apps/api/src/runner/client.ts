import { request, type IncomingMessage } from "node:http";
import { runnerError, runnerStatus, type RunnerAction, type RunnerStatus } from "./protocol.js";

type RunnerReply = { code: 200 | 202; body: RunnerStatus } | { code: 409 | 503; body: { error: string } };

async function readReply(response: IncomingMessage): Promise<RunnerReply> {
  let body = "";
  response.setEncoding("utf8");
  for await (const chunk of response) {
    body += chunk;
    if (body.length > 4096) throw new Error("Runner helper response exceeded its size limit.");
  }
  const data: unknown = JSON.parse(body);
  const code = response.statusCode;
  if (code === 200 || code === 202) return { code, body: runnerStatus.parse(data) };
  if (code === 409) return { code, body: runnerError.parse(data) };
  throw new Error("Unexpected response from the runner helper.");
}

export async function contactRunner(socketPath: string, action: "status" | RunnerAction): Promise<RunnerReply> {
  try {
    return await new Promise<RunnerReply>((resolve, reject) => {
      const req = request({
        socketPath,
        path: `/${action}`,
        method: action === "status" ? "GET" : "POST",
        signal: AbortSignal.timeout(6_000),
      }, (res) => {
        void readReply(res).then(resolve, reject);
      });
      req.once("error", reject);
      req.end();
    });
  } catch {
    return { code: 503, body: { error: "Runner controls unavailable. Check the local runner helper." } };
  }
}
