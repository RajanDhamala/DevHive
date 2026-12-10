import { apiRequest } from "../api";

export type RunnerStatus = {
  state: "stopped" | "starting" | "running" | "stopping" | "restarting" | "unhealthy" | "unavailable";
  message: string | null;
};
export type RunnerAction = "start" | "stop" | "restart";

export const runnerKey = ["runner"] as const;
export const runnerStatusKey = (ownerId: string) => [...runnerKey, ownerId] as const;

export function getRunnerStatus(signal: AbortSignal) {
  return apiRequest<RunnerStatus>("/api/runner/status", { signal });
}

export function changeRunnerState(action: RunnerAction) {
  return apiRequest<RunnerStatus>(`/api/runner/${action}`, { method: "POST" });
}
