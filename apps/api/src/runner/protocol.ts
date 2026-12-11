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

export function runnerSocketPath() {
  return process.env.DEVHIVE_RUNNER_SOCKET || join(
    tmpdir(),
    `devhive-runner-${process.getuid?.() ?? "local"}`,
    "control.sock",
  );
}
