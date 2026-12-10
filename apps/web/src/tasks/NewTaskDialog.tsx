import { useEffect, useRef, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { subtleButton } from "../dashboard/styles";
import type { Project } from "../projects/api";
import { createTask, taskListKey, taskPriorities, taskStatuses, type TaskPriority, type TaskStatus } from "./api";

const fieldClass = "mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring";

export function NewTaskDialog({
  ownerId, projects, defaultProjectId, onClose, onCreated,
}: {
  ownerId: string;
  projects: Project[];
  defaultProjectId?: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const queryClient = useQueryClient();
  const creation = useMutation({
    mutationFn: createTask,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: taskListKey(ownerId) });
      onCreated();
      dialogRef.current?.close();
    },
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creation.isPending) return;

    const fields = new FormData(event.currentTarget);
    const description = String(fields.get("description") ?? "").trim();
    creation.mutate({
      projectId: String(fields.get("projectId") ?? ""),
      title: String(fields.get("title") ?? ""),
      description: description || undefined,
      status: fields.get("status") as TaskStatus,
      priority: fields.get("priority") as TaskPriority,
    });
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="new-task-title"
      onClose={onClose}
      onCancel={(event) => { if (creation.isPending) event.preventDefault(); }}
      className="fixed inset-0 m-auto h-fit max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/55"
    >
      <header className="flex items-center justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
        <h2 id="new-task-title" className="text-xl font-semibold tracking-tight">New task</h2>
        <button
          type="button"
          aria-label="Close dialog"
          className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
          disabled={creation.isPending}
          onClick={() => dialogRef.current?.close()}
        >
          <X size={17} aria-hidden="true" />
        </button>
      </header>

      <form onSubmit={submit}>
        <fieldset disabled={creation.isPending} className="grid gap-4 px-5 py-5 sm:px-6">
          <label className="text-sm font-medium">
            Task title
            <input name="title" className={fieldClass} placeholder="e.g. Review the contribution calendar" maxLength={120} required autoFocus />
          </label>
          <label className="text-sm font-medium">
            Project
            <select
              name="projectId"
              required
              defaultValue={defaultProjectId ?? (projects.length === 1 ? projects[0].id : "")}
              className={fieldClass}
            >
              <option value="" disabled>Select a project</option>
              {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium">
            Description <span className="font-normal text-muted-foreground">(optional)</span>
            <textarea name="description" className={fieldClass + " resize-y"} rows={4} maxLength={10000} />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium">
              Priority
              <select name="priority" defaultValue="MEDIUM" className={fieldClass}>
                {Object.entries(taskPriorities).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="text-sm font-medium">
              Status
              <select name="status" defaultValue="PENDING" className={fieldClass}>
                {Object.entries(taskStatuses).map(([value, status]) => <option key={value} value={value}>{status.label}</option>)}
              </select>
            </label>
          </div>
          {creation.isError && <p role="alert" className="text-sm text-destructive">{creation.error.message}</p>}
        </fieldset>
        <footer className="flex justify-end gap-2 border-t border-border px-5 py-4 sm:px-6">
          <button type="button" className={subtleButton} disabled={creation.isPending} onClick={() => dialogRef.current?.close()}>Cancel</button>
          <button type="submit" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60" disabled={creation.isPending}>
            <Plus size={16} aria-hidden="true" /> {creation.isPending ? "Creating…" : "Create task"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
