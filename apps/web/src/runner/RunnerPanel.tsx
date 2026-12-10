import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Play, RotateCw, Square, Terminal } from "lucide-react";
import { useState } from "react";
import { emptyIcon, panel, panelTitle, subtleButton } from "../dashboard/styles";
import { cn } from "../lib/utils";
import { changeRunnerState, getRunnerStatus, runnerStatusKey, type RunnerAction, type RunnerStatus } from "./api";

const states = {
  stopped: { label: "Stopped", dot: "bg-muted-foreground" },
  starting: { label: "Starting…", dot: "bg-blue-500" },
  running: { label: "Running", dot: "bg-emerald-500" },
  stopping: { label: "Stopping…", dot: "bg-blue-500" },
  restarting: { label: "Restarting…", dot: "bg-blue-500" },
  unhealthy: { label: "Unhealthy", dot: "bg-amber-500" },
  unavailable: { label: "Unavailable", dot: "bg-destructive" },
} satisfies Record<RunnerStatus["state"], { label: string; dot: string }>;

function isChanging(state?: RunnerStatus["state"]) {
  return state === "starting" || state === "stopping" || state === "restarting";
}

export function RunnerPanel({ ownerId }: { ownerId: string }) {
  const queryClient = useQueryClient();
  const key = runnerStatusKey(ownerId);
  const [confirmation, setConfirmation] = useState<"stop" | "restart">();
  const runner = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getRunnerStatus(signal),
    refetchInterval: (query) => isChanging(query.state.data?.state) ? 1_000 : 10_000,
    retry: false,
  });
  const operation = useMutation({
    mutationFn: changeRunnerState,
    onMutate: () => queryClient.cancelQueries({ queryKey: key }),
    onSuccess: (status) => queryClient.setQueryData(key, status),
    onError: () => queryClient.invalidateQueries({ queryKey: key }),
  });

  const state = runner.isError ? "unavailable" : runner.data?.state;
  const status = state ? states[state] : { label: "Checking…", dot: "bg-muted-foreground" };
  const busy = operation.isPending || isChanging(state);
  const canStart = state === "stopped" && !busy;
  const canInterrupt = (state === "running" || state === "unhealthy") && !busy;
  const message = operation.error?.message ?? runner.error?.message ?? runner.data?.message;

  function apply(action: RunnerAction) {
    setConfirmation(undefined);
    operation.mutate(action);
  }

  return (
    <section aria-labelledby="runner-heading" className={cn(panel, "grid gap-3 p-4 sm:p-5")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className={emptyIcon}><Terminal size={19} aria-hidden="true" /></span>
          <div>
            <h2 id="runner-heading" className={panelTitle}>Runner</h2>
            <p role="status" className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground">
              <span className={cn("size-2 rounded-full", status.dot)} aria-hidden="true" />
              {status.label}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2" aria-label="Runner controls" role="group">
          <button type="button" className={`${subtleButton} enabled:border-primary enabled:bg-primary enabled:text-primary-foreground enabled:hover:opacity-90`} disabled={!canStart || Boolean(confirmation)} onClick={() => apply("start")}>
            <Play size={15} aria-hidden="true" /> Start
          </button>
          <button type="button" className={subtleButton} disabled={!canInterrupt || Boolean(confirmation)} onClick={() => setConfirmation("stop")}>
            <Square size={14} aria-hidden="true" /> Stop
          </button>
          <button type="button" className={subtleButton} disabled={!canInterrupt || Boolean(confirmation)} onClick={() => setConfirmation("restart")}>
            <RotateCw size={15} aria-hidden="true" /> Restart
          </button>
        </div>
      </div>
      {confirmation && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-background px-3 py-2.5">
          <p className="mr-auto text-sm text-muted-foreground">This can interrupt commands running in the workspace.</p>
          <button type="button" className={subtleButton} onClick={() => setConfirmation(undefined)}>Cancel</button>
          <button type="button" className={subtleButton} disabled={!canInterrupt} onClick={() => apply(confirmation)}>
            {confirmation === "stop" ? "Confirm stop" : "Confirm restart"}
          </button>
        </div>
      )}
      {message && <p className="text-sm text-destructive" role="alert">{message}</p>}
    </section>
  );
}
