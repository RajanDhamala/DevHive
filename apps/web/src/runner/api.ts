import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "../api";

export type RunnerStatus = {
  state: "stopped" | "starting" | "running" | "stopping" | "restarting" | "unhealthy" | "unavailable";
  message: string | null;
};
export type RunnerAction = "start" | "stop" | "restart";

export const runnerKey = ["runner"] as const;
export const runnerStatusKey = (ownerId: string) => [...runnerKey, ownerId] as const;
const statusRefreshMs = 30_000;

export function isRunnerChanging(state?: RunnerStatus["state"]) {
  return state === "starting" || state === "stopping" || state === "restarting";
}

export function useRunnerStatus(ownerId: string) {
  return useQuery({
    queryKey: runnerStatusKey(ownerId),
    queryFn: ({ signal }) => apiRequest<RunnerStatus>("/api/runner/status", { signal }),
    staleTime: statusRefreshMs,
    refetchInterval: (query) => {
      const state = query.state.data?.state;
      if (state === "unavailable" || query.state.status === "error") return 10_000;
      return isRunnerChanging(state) ? 1_000 : statusRefreshMs;
    },
    retry: false,
  });
}

export function changeRunnerState(action: RunnerAction) {
  return apiRequest<RunnerStatus>(`/api/runner/${action}`, { method: "POST" });
}
