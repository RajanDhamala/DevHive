import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, ChevronRight, Folder, GitBranch, Plus } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { useDashboard } from "../dashboard/DashboardLayout";
import { projectPath } from "../dashboard/navigation";
import { emptyIcon, pageTitle, panel, panelTitle, subtleButton } from "../dashboard/styles";
import { cn } from "../lib/utils";
import {
  changeProjectStatus, projectListKey, projectStatuses, useProjects, type Project, type ProjectStatus,
} from "../projects/api";
import { NewProjectDialog } from "../projects/NewProjectDialog";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

function ProjectRow({ project, ownerId }: { project: Project; ownerId: string }) {
  const queryClient = useQueryClient();
  const statusChange = useMutation({
    mutationFn: (status: ProjectStatus) => changeProjectStatus(project.id, status),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: projectListKey(ownerId) }),
  });

  return (
    <li className="relative grid gap-3 px-4 py-4 hover:bg-muted/40 sm:grid-cols-[minmax(0,1fr)_auto] sm:px-5">
      <div className="flex min-w-0 items-start gap-3">
        <span className={emptyIcon}><Folder size={19} aria-hidden="true" /></span>
        <div className="min-w-0">
          <h3 className="font-semibold break-words">
            <Link className="after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring" to={projectPath(project.id)}>{project.name}</Link>
          </h3>
          {project.repositoryUrl && (
            <a
              href={project.repositoryUrl}
              target="_blank"
              rel="noreferrer"
              className="relative z-10 mt-1 inline-flex max-w-full items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground hover:underline"
            >
              <GitBranch size={14} className="shrink-0" aria-hidden="true" />
              <span className="truncate">{project.repositoryUrl}</span>
              <ArrowUpRight size={13} className="shrink-0" aria-hidden="true" />
            </a>
          )}
          {project.instructions && (
            <details className="mt-2 text-sm">
              <summary className="relative z-10 w-fit cursor-pointer font-medium text-muted-foreground">Agent instructions</summary>
              <p className="mt-2 leading-relaxed wrap-anywhere whitespace-pre-wrap text-foreground">{project.instructions}</p>
            </details>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end sm:gap-3">
        <time className="text-xs whitespace-nowrap text-muted-foreground" dateTime={project.createdAt} title="Created">
          {dateFormat.format(new Date(project.createdAt))}
        </time>
        <select
          aria-label={`Status for ${project.name}`}
          value={project.status}
          disabled={statusChange.isPending}
          onChange={(event) => statusChange.mutate(event.currentTarget.value as ProjectStatus)}
          className={cn("relative z-10 min-h-8 min-w-29 rounded-lg px-2 text-xs font-semibold disabled:opacity-60", projectStatuses[project.status].color)}
        >
          {Object.entries(projectStatuses).map(([value, status]) => <option key={value} value={value} className="bg-card text-foreground">{status.label}</option>)}
        </select>
        <ChevronRight size={16} className="hidden shrink-0 text-muted-foreground sm:block" aria-hidden="true" />
        {statusChange.isError && <p role="alert" className="basis-full text-xs text-destructive">{statusChange.error.message}</p>}
      </div>
    </li>
  );
}

export function ProjectsPage() {
  const { owner } = useDashboard();
  const projects = useProjects(owner.id);
  const [searchParams, setSearchParams] = useSearchParams();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [filter, setFilter] = useState<ProjectStatus | "all">("all");
  const visible = filter === "all" ? projects.data : projects.data?.filter((project) => project.status === filter);
  const initialTemplateId = searchParams.get("template") || undefined;

  function closeDialog() {
    setDialogOpen(false);
    if (searchParams.has("template")) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("template");
      setSearchParams(nextParams, { replace: true });
    }
  }

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className={pageTitle}>Projects</h1>
          <p className="mt-1 text-sm text-muted-foreground">Track work and save instructions for your agents.</p>
        </div>
        <button
          type="button"
          className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-3.5 text-sm font-semibold text-primary-foreground hover:opacity-90"
          onClick={() => setDialogOpen(true)}
        >
          <Plus size={18} aria-hidden="true" /> New project
        </button>
      </header>

      <section aria-labelledby="project-list-title" className={panel}>
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
          <h2 id="project-list-title" className={panelTitle}>{filter === "all" ? "All projects" : projectStatuses[filter].label}</h2>
          <select
            aria-label="Filter projects by status"
            value={filter}
            onChange={(event) => setFilter(event.currentTarget.value as ProjectStatus | "all")}
            className="min-h-9 rounded-lg border border-border bg-card px-2.5 text-[13px]"
          >
            <option value="all">All statuses</option>
            {Object.entries(projectStatuses).map(([value, status]) => <option key={value} value={value}>{status.label}</option>)}
          </select>
        </header>

        {projects.isPending && <p role="status" className="p-5 text-sm text-muted-foreground">Loading projects…</p>}
        {projects.isError && !visible && (
          <div className="grid gap-3 p-5 text-sm">
            <p role="alert" className="text-destructive">{projects.error.message}</p>
            <button type="button" className={subtleButton} onClick={() => void projects.refetch()}>Try again</button>
          </div>
        )}
        {visible?.length === 0 && (
          <div className="flex min-h-49 flex-col items-center justify-center gap-2 px-5 py-8 text-center">
            <span className={emptyIcon}><Folder size={20} aria-hidden="true" /></span>
            <p className="font-semibold">{filter === "all" ? "No projects yet" : "No projects with this status"}</p>
            {filter === "all" && <p className="text-sm text-muted-foreground">Create a project to get started.</p>}
          </div>
        )}
        {!!visible?.length && (
          <ul className="divide-y divide-border">
            {visible.map((project) => <ProjectRow project={project} ownerId={owner.id} key={project.id} />)}
          </ul>
        )}
      </section>

      {(dialogOpen || initialTemplateId) && (
        <NewProjectDialog
          key={initialTemplateId ?? "blank"}
          ownerId={owner.id}
          initialTemplateId={initialTemplateId}
          onClose={closeDialog}
          onCreated={() => setFilter("all")}
        />
      )}
    </>
  );
}
