import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Folder, GitCommitHorizontal, ListChecks, Plus } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { useDashboard } from "../dashboard/DashboardLayout";
import { navigation } from "../dashboard/navigation";
import { emptyIcon, pageTitle, panel, panelLink, panelTitle, subtleButton } from "../dashboard/styles";
import { cn } from "../lib/utils";
import { useProjects } from "../projects/api";
import { changeTaskStatus, taskListKey, taskPriorities, taskStatuses, useTasks, type Task, type TaskStatus } from "../tasks/api";
import { NewTaskDialog } from "../tasks/NewTaskDialog";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const filterClass = "min-h-9 max-w-full truncate rounded-lg border border-border bg-card px-2.5 text-[13px]";

function TaskRow({ task, ownerId, projectName }: { task: Task; ownerId: string; projectName: string }) {
  const queryClient = useQueryClient();
  const waiting = task.prerequisites.some((item) => item.status !== "COMPLETED");
  const statusChange = useMutation({
    mutationFn: (status: TaskStatus) => changeTaskStatus(task.id, status),
    onSettled: () => queryClient.invalidateQueries({ queryKey: taskListKey(ownerId) }),
  });

  return (
    <li className="grid gap-3 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:px-5">
      <div className="flex min-w-0 items-start gap-3">
        <span className={emptyIcon}><ListChecks size={19} aria-hidden="true" /></span>
        <div className="min-w-0">
          {task.plan && <p className="mb-1 text-xs font-medium wrap-anywhere text-muted-foreground">
            Roadmap v{task.plan.roadmapRevision} · {task.milestone} · Task {task.step}
          </p>}
          <h3 className="font-semibold wrap-anywhere">{task.title}</h3>
          <p className="mt-1 flex items-center gap-1.5 text-[13px] text-muted-foreground">
            <Folder size={14} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{projectName}</span>
          </p>
          {task.prerequisites.length > 0 && (
            <p className="mt-2 text-[13px] wrap-anywhere text-muted-foreground">
              {waiting ? "Waiting for " : "Completed prerequisites · "}
              {task.prerequisites.filter((item) => !waiting || item.status !== "COMPLETED")
                .map((item) => `#${item.step} ${item.title}`).join(", ")}
            </p>
          )}
          {task.description && (
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer font-medium text-muted-foreground">{task.plan ? "Task details" : "Description"}</summary>
              <p className="mt-2 leading-relaxed wrap-anywhere whitespace-pre-wrap text-foreground">{task.description}</p>
              {task.acceptance && <p className="mt-2 leading-relaxed wrap-anywhere whitespace-pre-wrap">
                <strong className="font-medium">Acceptance checks</strong>{" · "}{task.acceptance}
              </p>}
              {task.proposedCommit && <p className="mt-2 flex items-start gap-2 text-[13px] wrap-anywhere text-muted-foreground">
                <GitCommitHorizontal size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>Proposed commit · <code>{task.proposedCommit}</code></span>
              </p>}
            </details>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end sm:gap-3">
        <span className={cn(
          "text-xs whitespace-nowrap",
          task.priority === "HIGH" ? "font-medium text-destructive" : "text-muted-foreground",
        )}>
          {taskPriorities[task.priority]} priority
        </span>
        <time className="text-xs whitespace-nowrap text-muted-foreground" dateTime={task.createdAt} title="Created">
          {dateFormat.format(new Date(task.createdAt))}
        </time>
        <select
          aria-label={`Status for ${task.title}`}
          value={task.status}
          disabled={statusChange.isPending}
          onChange={(event) => statusChange.mutate(event.currentTarget.value as TaskStatus)}
          className={cn("min-h-8 min-w-29 rounded-lg px-2 text-xs font-semibold disabled:opacity-60", taskStatuses[task.status].color)}
        >
          {Object.entries(taskStatuses).map(([value, status]) => (
            <option key={value} value={value} className="bg-card text-foreground"
              disabled={waiting && (value === "IN_PROGRESS" || value === "COMPLETED")}>{status.label}</option>
          ))}
        </select>
        {statusChange.isError && <p role="alert" className="basis-full text-xs text-destructive">{statusChange.error.message}</p>}
      </div>
    </li>
  );
}

export function TasksPage() {
  const { owner } = useDashboard();
  const tasks = useTasks(owner.id);
  const projects = useProjects(owner.id);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<TaskStatus | "all">("all");
  const [params, setParams] = useSearchParams();
  const projectFilter = params.get("project") || "all";
  function setProjectFilter(id: string) {
    const next = new URLSearchParams(params);
    if (id === "all") next.delete("project");
    else next.set("project", id);
    setParams(next, { replace: true });
  }

  const projectList = projects.data ?? [];
  const projectNames = new Map(projectList.map(({ id, name }) => [id, name]));
  const missingProjectName = projects.isPending ? "Loading project…" : "Project unavailable";
  const visible = tasks.data?.filter((task) =>
    (statusFilter === "all" || task.status === statusFilter) &&
    (projectFilter === "all" || task.projectId === projectFilter),
  );
  const isFiltered = statusFilter !== "all" || projectFilter !== "all";

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className={pageTitle}>Tasks</h1>
          <p className="mt-1 text-sm text-muted-foreground">Track work across your DevHive projects.</p>
        </div>
        <button
          type="button"
          className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-3.5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60"
          onClick={() => setDialogOpen(true)}
          disabled={!projectList.length}
        >
          <Plus size={18} aria-hidden="true" /> New task
        </button>
      </header>

      <section aria-labelledby="task-list-title" className={panel}>
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
          <h2 id="task-list-title" className={panelTitle}>{isFiltered ? "Filtered tasks" : "All tasks"}</h2>
          <div className="flex max-w-full flex-wrap gap-2">
            {projectList.length > 0 && (
              <select
                aria-label="Filter tasks by project"
                value={projectFilter}
                onChange={(event) => setProjectFilter(event.currentTarget.value)}
                className={cn(filterClass, "max-w-56")}
              >
                <option value="all">All projects</option>
                {projectList.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
            )}
            <select
              aria-label="Filter tasks by status"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.currentTarget.value as TaskStatus | "all")}
              className={filterClass}
            >
              <option value="all">All statuses</option>
              {Object.entries(taskStatuses).map(([value, status]) => <option key={value} value={value}>{status.label}</option>)}
            </select>
          </div>
        </header>

        {projects.isError && !projectList.length && (
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-3 text-sm">
            <p role="alert" className="text-destructive">Could not load projects for task creation.</p>
            <button type="button" className={subtleButton} onClick={() => void projects.refetch()}>Retry projects</button>
          </div>
        )}
        {tasks.isPending && <p role="status" className="p-5 text-sm text-muted-foreground">Loading tasks…</p>}
        {tasks.isError && !visible && (
          <div className="grid gap-3 p-5 text-sm">
            <p role="alert" className="text-destructive">{tasks.error.message}</p>
            <button type="button" className={subtleButton} onClick={() => void tasks.refetch()}>Try again</button>
          </div>
        )}
        {visible?.length === 0 && (
          <div className="flex min-h-49 flex-col items-center justify-center gap-2 px-5 py-8 text-center">
            <span className={emptyIcon}><ListChecks size={20} aria-hidden="true" /></span>
            <p className="font-semibold">{isFiltered ? "No matching tasks" : "No tasks yet"}</p>
            {projects.isSuccess && !projectList.length && (
              <Link className={panelLink} to={navigation.projects.path}>Create a project first</Link>
            )}
          </div>
        )}
        {!!visible?.length && (
          <ul className="divide-y divide-border">
            {visible.map((task) => (
              <TaskRow key={task.id} task={task} ownerId={owner.id} projectName={projectNames.get(task.projectId) ?? missingProjectName} />
            ))}
          </ul>
        )}
      </section>

      {dialogOpen && (
        <NewTaskDialog
          ownerId={owner.id}
          projects={projectList}
          defaultProjectId={projectNames.has(projectFilter) ? projectFilter : undefined}
          onClose={() => setDialogOpen(false)}
          onCreated={() => {
            setProjectFilter("all");
            setStatusFilter("all");
          }}
        />
      )}
    </>
  );
}
