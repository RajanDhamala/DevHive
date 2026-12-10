import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

export const runnerActions = ["start", "stop", "restart"] as const;
export type RunnerAction = typeof runnerActions[number];

export const runnerStatus = z.strictObject({
  state: z.enum(["stopped", "starting", "running", "stopping", "restarting", "unhealthy", "unavailable"]),
  message: z.string().max(256).nullable(),
});
export type RunnerStatus = z.infer<typeof runnerStatus>;

export const runnerError = z.strictObject({ error: z.string().max(256) });

export function runnerSocketPath() {
  return process.env.DEVHIVE_RUNNER_SOCKET || join(
    tmpdir(),
    `devhive-runner-${process.getuid?.() ?? "local"}`,
    "control.sock",
  );
}
