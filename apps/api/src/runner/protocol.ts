import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { githubCloneUrl } from "../projects/repository.js";

export const runnerActions = ["start", "stop", "restart"] as const;
export type RunnerAction = typeof runnerActions[number];

export const runnerStatus = z.strictObject({
  state: z.enum(["stopped", "starting", "running", "stopping", "restarting", "unhealthy", "unavailable"]),
  message: z.string().max(256).nullable(),
});
export type RunnerStatus = z.infer<typeof runnerStatus>;

export const runnerError = z.strictObject({ error: z.string().max(256) });
const cloneUrl = z.string().refine((value) => githubCloneUrl(value) === value);
export const runnerCheckout = z.strictObject({
  id: z.uuid(),
  repositoryUrl: cloneUrl,
  previousCheckoutUrl: cloneUrl.optional(),
});
export type RunnerCheckout = z.infer<typeof runnerCheckout>;

export const plannerClient = z.enum(["codex", "claude-code"]);
const roadmapRequest = z.strictObject({
  id: z.uuid(),
  repositoryUrl: cloneUrl,
  client: plannerClient,
  name: z.string().max(256),
  brief: z.string().max(10000).nullable(),
  roadmap: z.string().max(16000).nullable(),
  reference: z.boolean(),
});
export type RunnerPlan = z.infer<typeof roadmapRequest>;
const executionRequest = roadmapRequest.omit({ repositoryUrl: true, reference: true }).extend({
  kind: z.literal("execution"),
  roadmap: z.string().min(1).max(16000),
});
export const runnerPlan = z.union([roadmapRequest, executionRequest]);
export type PlannerRequest = z.infer<typeof runnerPlan>;
export const plannerReply = z.union([
  z.strictObject({ markdown: z.string() }),
  z.strictObject({ execution: z.string() }),
  z.strictObject({ failure: z.enum(["busy", "snapshot", "login", "missing", "timeout", "failed", "unavailable"]) }),
]);
export type PlannerReply = z.infer<typeof plannerReply>;

export function runnerSocketPath() {
  return process.env.DEVHIVE_RUNNER_SOCKET || join(
    tmpdir(),
    `devhive-runner-${process.getuid?.() ?? "local"}`,
    "control.sock",
  );
}
