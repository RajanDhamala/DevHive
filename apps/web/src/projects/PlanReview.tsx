import { useMutation, useQueryClient } from "@tanstack/react-query";
import { GitCommitHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { clients } from "../agents/api";
import { field, primaryButton } from "../agents/controls";
import { subtleButton } from "../dashboard/styles";
import { cn } from "../lib/utils";
import { taskListKey, taskPriorities } from "../tasks/api";
import { ProjectDocumentDialog } from "./ProjectDocumentDialog";
import { projectDetailKey, reviewExecutionPlan, type ExecutionPlan, type PlanStep, type ProjectDetail } from "./api";
import { planSummary, removeStep } from "./plan";

const body = "min-h-0 flex-1 overflow-auto overscroll-contain px-5 py-5 sm:px-7";
const footer = "flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-3 py-3 sm:px-7";
const danger = cn(primaryButton, "bg-red-700 text-white");

function StepEditor({ steps, index, onApply, onCancel }: {
  steps: PlanStep[];
  index: number;
  onApply: (steps: PlanStep[]) => void;
  onCancel: () => void;
}) {
  const current = steps[index];
  const [step, setStep] = useState<PlanStep>(current ?? {
    milestone: steps.at(-1)?.milestone ?? "", title: "", priority: "MEDIUM",
    description: "", acceptance: "", proposedCommit: "", dependsOn: [],
  });
  const [confirm, setConfirm] = useState(false);
  const dependent = steps.findIndex((item) => item.dependsOn.includes(index + 1));
  const valid = [step.title, step.milestone, step.description, step.acceptance, step.proposedCommit].every((value) => value.trim());
  function toggle(number: number, checked: boolean) {
    const dependsOn = checked ? [...step.dependsOn, number].sort((a, b) => a - b) : step.dependsOn.filter((n) => n !== number);
    setStep({ ...step, dependsOn });
  }
  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={(event) => {
      event.preventDefault();
      if (!valid || confirm) return;
      const updated = steps.slice();
      updated[index] = step;
      onApply(updated);
    }}>
      <div className={body}>
        <div className="grid min-w-0 gap-4 text-sm font-medium sm:grid-cols-[minmax(0,1fr)_10rem]">
          <label>Milestone
            <input className={field} required maxLength={120} value={step.milestone} onChange={(e) => setStep({ ...step, milestone: e.target.value })} />
          </label>
          <label>Priority
            <select className={field} value={step.priority} onChange={(e) => setStep({ ...step, priority: e.target.value as PlanStep["priority"] })}>
              {Object.entries(taskPriorities).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="sm:col-span-2">Task title
            <input autoFocus className={field} required maxLength={120} value={step.title} onChange={(e) => setStep({ ...step, title: e.target.value })} />
          </label>
          <label className="sm:col-span-2">Description
            <textarea className={field} rows={3} required maxLength={1000} value={step.description} onChange={(e) => setStep({ ...step, description: e.target.value })} />
          </label>
          <label className="sm:col-span-2">Acceptance checks
            <textarea className={field} rows={2} required maxLength={600} value={step.acceptance} onChange={(e) => setStep({ ...step, acceptance: e.target.value })} />
          </label>
          <label className="sm:col-span-2">Proposed commit
            <input className={cn(field, "font-mono")} required maxLength={160} value={step.proposedCommit} onChange={(e) => setStep({ ...step, proposedCommit: e.target.value })} />
          </label>
          {index > 0 && <fieldset className="min-w-0 sm:col-span-2">
            <legend className="mb-1">Prerequisites</legend>
            {steps.slice(0, index).map((item, i) => (
              <label key={i} className="flex items-start gap-2 py-1.5 font-normal wrap-anywhere">
                <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={step.dependsOn.includes(i + 1)}
                  onChange={(e) => toggle(i + 1, e.target.checked)} />
                {i + 1}. {item.title}
              </label>
            ))}
          </fieldset>}
          {current && steps.length > 1 && dependent !== -1 && (
            <p className="font-normal text-muted-foreground sm:col-span-2">To remove this task, first remove it from task {dependent + 1}’s prerequisites.</p>
          )}
        </div>
      </div>
      <footer className={footer}>
        {confirm ? <>
          <span className="mr-auto text-sm">Remove task {index + 1} from the draft?</span>
          <button type="button" className={subtleButton} onClick={() => setConfirm(false)}>Keep task</button>
          <button type="button" className={danger} onClick={() => onApply(removeStep(steps, index))}>Confirm removal</button>
        </> : <>
          {current && steps.length > 1 && dependent === -1 &&
            <button type="button" onClick={() => setConfirm(true)} className={cn(subtleButton, "mr-auto text-destructive")}>
              <Trash2 size={15} aria-hidden="true" /> Remove
            </button>}
          <button type="button" className={subtleButton} onClick={onCancel}>Cancel</button>
          <button className={cn(primaryButton, "max-sm:px-2 max-sm:text-[13px]")} disabled={!valid} type="submit">{current ? "Apply changes" : "Add to plan"}</button>
        </>}
      </footer>
    </form>
  );
}

export default function PlanReview({ project, ownerId, plan, onClose }: {
  project: ProjectDetail;
  ownerId: string;
  plan: ExecutionPlan;
  onClose: () => void;
}) {
  // Keep the original version while the project polls. Never apply edits over another review.
  const [steps, setSteps] = useState(plan.steps);
  const [editing, setEditing] = useState<number>();
  const [discard, setDiscard] = useState(false);
  const queryClient = useQueryClient();
  const review = useMutation({
    mutationFn: (decision: "save" | "discard" | "approve") => reviewExecutionPlan(project.id, plan, decision, steps),
    onSuccess: (_, decision) => {
      if (decision === "approve") void queryClient.invalidateQueries({ queryKey: taskListKey(ownerId) });
      onClose();
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: projectDetailKey(ownerId, project.id), exact: true }),
  });
  const changed = project.executionPlan?.id !== plan.id || project.executionPlan.version !== plan.version;
  const stale = project.roadmapRevision !== plan.roadmapRevision;
  const editable = !plan.approvedAt && !changed && !stale && !review.isPending;
  const title = editing === undefined ? "Execution plan" : editing === steps.length ? "Add task to plan" : `Edit task ${editing + 1}`;
  return (
    <ProjectDocumentDialog title={title} busy={review.isPending} onClose={onClose}>
      {editing !== undefined ? (
        <StepEditor steps={steps} index={editing} onCancel={() => setEditing(undefined)}
          onApply={(next) => { setSteps(next); setEditing(undefined); review.reset(); }} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3 text-sm sm:px-7">
            <div>
              <p className="font-semibold">{planSummary(steps)}</p>
              <p className="mt-1 text-xs text-muted-foreground">{clients[plan.client]} · Roadmap revision {plan.roadmapRevision} · {plan.approvedAt ? "Approved" : steps === plan.steps ? "Draft" : "Unsaved changes"}</p>
            </div>
            {editable && !discard && <button type="button" className={subtleButton} disabled={steps.length >= 24} onClick={() => setEditing(steps.length)}>
              <Plus size={15} aria-hidden="true" /> Add task
            </button>}
          </div>
          <div className={body}>
            <ol className="grid gap-4">
              {steps.map((step, i) => (
                <li key={i} className="min-w-0 wrap-anywhere">
                  {step.milestone !== steps[i - 1]?.milestone &&
                    <h3 className="mb-2.5 font-semibold">{step.milestone}</h3>}
                  <div className="grid gap-2 rounded-xl border border-border p-4 text-sm">
                    <div className="flex items-start gap-3">
                      <span className="grid size-6 shrink-0 place-items-center rounded-md bg-blue-100 text-xs font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-200">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <h4 className="font-semibold">{step.title}</h4>
                        <p className="mt-1 text-xs text-muted-foreground">{taskPriorities[step.priority]} priority · {step.dependsOn.length
                          ? "Depends on " + step.dependsOn.map((n) => "#" + n).join(", ") : "No prerequisites"}</p>
                      </div>
                      {editable && !discard && <button type="button" className={subtleButton} aria-label={`Edit task ${i + 1}`} onClick={() => setEditing(i)}>
                        <Pencil size={14} aria-hidden="true" /> Edit
                      </button>}
                    </div>
                    <p className="leading-relaxed whitespace-pre-wrap">{step.description}</p>
                    <p className="leading-relaxed whitespace-pre-wrap text-muted-foreground"><strong className="font-medium text-foreground">Acceptance checks</strong>{" · "}{step.acceptance}</p>
                    <div className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2">
                      <GitCommitHorizontal className="mt-0.5 shrink-0" size={16} aria-hidden="true" />
                      <code className="text-[13px]">{step.proposedCommit}</code>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          {!plan.approvedAt && <footer className={footer}>
            {review.isError && <p role="alert" className="basis-full text-sm text-destructive">{review.error.message}</p>}
            <p className="mr-auto flex-1 basis-full text-sm text-muted-foreground sm:basis-56">
              {changed ? "This plan changed. Reopen it to see the latest version."
                : discard ? "Discard this proposal permanently?"
                : stale ? "The roadmap changed. Discard this plan and generate a new one."
                : "Approval creates pending tasks. No agents run or commits are made."}
            </p>
            {changed ? <button type="button" className={subtleButton} onClick={onClose}>Close</button>
              : discard ? <>
                <button type="button" className={subtleButton} disabled={review.isPending} onClick={() => setDiscard(false)}>Cancel</button>
                <button type="button" className={danger} disabled={review.isPending} onClick={() => review.mutate("discard")}>Confirm discard</button>
              </> : <>
                <button type="button" className={cn(subtleButton, "max-sm:mr-auto")} disabled={review.isPending} onClick={() => setDiscard(true)}>Discard</button>
                <button type="button" className={subtleButton} disabled={!editable || steps === plan.steps} onClick={() => review.mutate("save")}>Save draft</button>
                <button type="button" className={cn(primaryButton, "max-sm:w-full")} disabled={!editable} onClick={() => review.mutate("approve")}>
                  Approve &amp; create {steps.length} task{steps.length === 1 ? "" : "s"}
                </button>
              </>}
          </footer>}
        </>
      )}
    </ProjectDocumentDialog>
  );
}
