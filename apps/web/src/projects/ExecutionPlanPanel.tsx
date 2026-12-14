import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, ListTree, LoaderCircle, Sparkles } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { Link } from "react-router";
import { clients } from "../agents/api";
import { primaryButton } from "../agents/controls";
import { navigation } from "../dashboard/navigation";
import { panel, panelLink, panelTitle, subtleButton } from "../dashboard/styles";
import { cn } from "../lib/utils";
import { generateExecutionPlan, projectDetailKey, type ExecutionPlan, type LocalPlanner, type ProjectDetail } from "./api";
import { planSummary } from "./plan";

const PlanReview = lazy(() => import("./PlanReview"));

export function ExecutionPlanPanel({ project, ownerId }: { project: ProjectDetail; ownerId: string }) {
  const plan = project.executionPlan;
  const current = plan && plan.roadmapRevision === project.roadmapRevision;
  const reviewable = plan && (current || !plan.approvedAt);
  const run = project.roadmapGeneration;
  const [client, setClient] = useState<LocalPlanner>(run?.client ?? "codex");
  const [opened, setOpened] = useState<ExecutionPlan>();
  const queryClient = useQueryClient();
  const generate = useMutation({
    mutationFn: () => generateExecutionPlan(project.id, client, project.roadmapRevision),
    onSettled: () => queryClient.invalidateQueries({ queryKey: projectDetailKey(ownerId, project.id), exact: true }),
  });
  const working = run && !run.error;
  const active = generate.isPending || (working && run.execution);
  const disabled = !!working || generate.isPending || !!project.roadmapDraft;
  const error = generate.error?.message ?? (run?.execution && run.client === client ? run.error : null);
  const tasksUrl = navigation.tasks.path + "?project=" + encodeURIComponent(project.id);

  return (
    <section aria-labelledby="plan-title" className={cn(panel, "flex flex-wrap items-center gap-4 p-4 sm:p-5")}>
      <div className="min-w-0 flex-1 basis-64">
        <div className="flex flex-wrap items-center gap-2.5">
          <ListTree size={19} className="text-muted-foreground" aria-hidden="true" />
          <h2 className={panelTitle} id="plan-title">Execution plan</h2>
          {reviewable && <span className="rounded-md bg-muted px-2 py-1 text-xs font-medium">
            {plan.approvedAt ? "Approved" : current ? "Ready for review" : "Outdated"}
          </span>}
        </div>
        <p role="status" className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
          {reviewable ? planSummary(plan.steps)
            : active ? `${clients[run?.client ?? client]} is planning tasks. You can leave this page.`
            : project.roadmapDraft ? "Review the pending roadmap draft before planning tasks."
            : working ? "Wait for roadmap generation to finish."
            : plan ? "Planning this revision will keep all existing tasks. Check for overlap before approval."
            : "Turn your saved roadmap and brief into tasks, dependencies and proposed commits."}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        {reviewable ? (
          <>
            <button type="button" className={plan.approvedAt ? subtleButton : primaryButton}
              aria-haspopup="dialog" onClick={() => setOpened(plan)}>
              {plan.approvedAt ? <><CheckCircle2 size={16} aria-hidden="true" /> View plan</> : "Review plan"}
            </button>
            {plan.approvedAt && <Link className={panelLink} to={tasksUrl}>View tasks <ArrowRight size={15} aria-hidden="true" /></Link>}
          </>
        ) : (
          <>
            <select aria-label="Execution planner" value={active && run?.execution ? run.client : client}
              onChange={(event) => { setClient(event.target.value as LocalPlanner); generate.reset(); }}
              disabled={disabled} className={cn(subtleButton, "min-h-10 cursor-pointer")}>
              <option value="codex">Codex</option>
              <option value="claude-code">Claude Code</option>
            </select>
            <button type="button" className={primaryButton} disabled={disabled} onClick={() => generate.mutate()}>
              {active ? <><LoaderCircle size={16} aria-hidden="true" className="animate-spin" /> Generating…</>
                : <><Sparkles size={16} aria-hidden="true" /> Generate execution plan</>}
            </button>
          </>
        )}
      </div>
      {!reviewable && !active && error && <p role="alert" className="basis-full text-sm text-destructive">{error}</p>}
      {opened && <Suspense fallback={null}>
        <PlanReview project={project} ownerId={ownerId} plan={opened} onClose={() => setOpened(undefined)} />
      </Suspense>}
    </section>
  );
}
