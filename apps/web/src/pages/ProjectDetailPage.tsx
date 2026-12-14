import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowUpRight, Bot, Check, Clipboard, Eye, FileText, Folder, GitBranch, Settings2 } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { Link, useParams } from "react-router";
import { ApiError } from "../api";
import { useDashboard } from "../dashboard/DashboardLayout";
import { navigation } from "../dashboard/navigation";
import { emptyIcon, pageTitle, panel, panelLink, panelTitle, subtleButton } from "../dashboard/styles";
import { cn } from "../lib/utils";
import { ProjectDocumentDialog, ProjectDocumentPreview } from "../projects/ProjectDocumentDialog";
import { ProjectRoadmap } from "../projects/ProjectRoadmap";
import { ExecutionPlanPanel } from "../projects/ExecutionPlanPanel";
import { ProjectWorkspace } from "../projects/ProjectWorkspace";
import { isTransientProjectError, projectListKey, projectStatuses, useProject, type Project, type ProjectDetail } from "../projects/api";

const ProjectBriefDialog = lazy(() => import("../projects/ProjectBriefDialog"));
const RepositorySettingsDialog = lazy(() => import("../projects/RepositorySettingsDialog"));

function PlannerHandoff({ project, ownerId }: { project: ProjectDetail; ownerId: string }) {
  const [dialog, setDialog] = useState<"prompt" | "source" | "brief">();
  const [copied, setCopied] = useState(false);
  const prompt = project.repositoryUrl ? [
    "# Review the repository and draft a roadmap",
    `\n## Repository to review\n${project.repositoryUrl}`,
    project.workspacePath
      ? `\n## Checkout\nUse \`${project.workspacePath}\` inside the DevHive runner when your session can access it. In a host session, use your local checkout of the same repository.`
      : "\n## Checkout\nUse a checkout of this repository that your session can read.",
    `\n## Project brief\n${project.instructions || "Summarize the current project and propose the next useful milestones for the owner to review."}`,
    "\n## Review steps",
    "1. Verify the checkout's Git remote and record the branch and exact commit you inspected. If you cannot access a checkout, tell me before drafting the roadmap.",
    "2. Read the README and repository guidance. Trace the main entry points and use source and tests to confirm what works today.",
    "3. Keep the checkout read-only during this review. Return a Markdown roadmap for the owner to review in DevHive.",
    "\n## Roadmap to return",
    "- Current state and evidence, with relevant repository paths.",
    "- Ordered milestones with goals, dependencies, and acceptance checks.",
    "- The first small task a worker can finish, with file paths and a verification command.",
    "- Open questions or decisions that need the owner’s input.",
    "\n## Delivery",
    `If DevHive MCP is connected, call get_project and verify the returned project ID is ${project.id} before submitting. Use submit_roadmap with markdown (up to 16,000 characters) and the roadmapRevision as revision. If MCP is unavailable, return Markdown here. Do not commit or push.`,
  ].join("\n") : null;

  async function copyPrompt() {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
    } catch {
      setCopied(false);
      setDialog("source");
    }
  }

  return (
    <aside className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-4">
      <ProjectWorkspace project={project} ownerId={ownerId} />
      <section aria-labelledby="planner-title" className={cn(panel, "grid gap-3 p-4 sm:p-5")}>
        <h2 id="planner-title" className={panelTitle}>Manual planner handoff</h2>
        {prompt ? (
          <>
            <p className="text-sm leading-relaxed text-muted-foreground">
              To plan in your own session, paste this prompt into Codex or Claude Code. Connect MCP to send a draft back for review.
            </p>
            <div className="grid gap-2">
              <button type="button" className={cn(subtleButton, "w-full")} onClick={() => void copyPrompt()}>
                <Clipboard size={16} aria-hidden="true" /> Copy planner prompt
              </button>
              <button type="button" className={cn(subtleButton, "w-full")} aria-haspopup="dialog" onClick={() => {
                setCopied(false);
                setDialog("prompt");
              }}>
                <Eye size={16} aria-hidden="true" /> Preview prompt
              </button>
              <Link className={cn(panelLink, "mt-1 gap-1.5")} to={project.hasPlanner ? navigation.agents.path : `${navigation.agents.path}?projectId=${project.id}`}>
                <Bot size={16} aria-hidden="true" /> {project.hasPlanner ? "Manage MCP planners" : "Connect MCP planner"}
              </Link>
            </div>
            {copied && !dialog && <p role="status" className="text-xs text-muted-foreground">Planner prompt copied.</p>}
          </>
        ) : <p className="text-sm text-muted-foreground">A repository URL is required to prepare a review prompt.</p>}
      </section>
      <button type="button" className={cn(subtleButton, "w-full px-4")} aria-haspopup="dialog" onClick={() => setDialog("brief")}>
        <FileText size={16} aria-hidden="true" /> Open project brief
      </button>
      {prompt && (dialog === "prompt" || dialog === "source") && (
        <ProjectDocumentDialog title="Planner prompt" onClose={() => setDialog(undefined)}
          actions={dialog === "prompt" && (
            <button type="button" className={subtleButton} onClick={() => void copyPrompt()}>
              {copied ? <Check size={16} aria-hidden="true" /> : <Clipboard size={16} aria-hidden="true" />}
              <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
            </button>
          )}>
          {dialog === "source" ? (
            <label className="flex min-h-0 flex-1 flex-col gap-3 p-5 text-sm sm:px-7">
              Select and copy the planner prompt below.
              <textarea aria-label="Planner prompt" value={prompt} readOnly onFocus={(event) => event.currentTarget.select()}
                className="min-h-0 w-full flex-1 resize-none rounded-lg border border-border bg-background p-3 font-mono text-sm leading-relaxed focus-visible:outline-2 focus-visible:outline-ring" />
            </label>
          ) : <ProjectDocumentPreview label="Prompt content" markdown={prompt} />}
        </ProjectDocumentDialog>
      )}
      {dialog === "brief" && (
        <Suspense fallback={null}>
          <ProjectBriefDialog project={project} ownerId={ownerId} onClose={() => setDialog(undefined)} />
        </Suspense>
      )}
    </aside>
  );
}

function ProjectHeader({ project, onManageRepository }: { project: Project; onManageRepository?: () => void }) {
  const repositories = [
    { label: "Reference", url: project.repositoryUrl !== project.destinationRepositoryUrl ? project.repositoryUrl : null },
    { label: "Destination", url: project.destinationRepositoryUrl },
  ];
  return (
    <header className={cn(panel, "flex flex-wrap items-start gap-4 p-4 sm:p-5")}>
      <span className={emptyIcon}><Folder size={20} aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className={cn(pageTitle, "wrap-anywhere")}>{project.name}</h1>
          <span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", projectStatuses[project.status].color)}>{projectStatuses[project.status].label}</span>
        </div>
        {repositories.map(({ label, url }) => url && (
          <a key={label} href={url} target="_blank" rel="noreferrer" className="mt-2 flex w-fit max-w-full items-start gap-1.5 text-sm wrap-anywhere text-muted-foreground hover:text-foreground hover:underline">
            <GitBranch size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span><span className="font-medium text-foreground">{label}</span>{" "}{url}</span>
            <ArrowUpRight size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          </a>
        ))}
      </div>
      {onManageRepository && <button type="button" className={cn(subtleButton, "shrink-0")} aria-haspopup="dialog" onClick={onManageRepository}>
        <Settings2 size={16} aria-hidden="true" /> Repository settings
      </button>}
    </header>
  );
}

export function ProjectDetailPage() {
  const { owner } = useDashboard();
  const { projectId = "" } = useParams();
  const project = useProject(owner.id, projectId);
  const [settingsProject, setSettingsProject] = useState<string>();
  const queryClient = useQueryClient();
  const missing = project.error instanceof ApiError && (project.error.status === 404 || project.error.status === 400);
  const cachedProject = !project.data && (!project.error || isTransientProjectError(project.error))
    ? queryClient.getQueryData<{ projects: Project[] }>(projectListKey(owner.id))?.projects.find(({ id }) => id === projectId)
    : undefined;
  const headerProject = project.data ?? cachedProject;
  const repositoryManagement = project.data?.repositoryManagement;

  return (
    <>
      <Link to={navigation.projects.path} className={cn(panelLink, "w-fit")}><ArrowLeft size={15} aria-hidden="true" /> All projects</Link>
      {headerProject && <ProjectHeader project={headerProject}
        onManageRepository={repositoryManagement ? () => setSettingsProject(projectId) : undefined} />}
      {project.data && repositoryManagement && settingsProject === projectId && (
        <Suspense fallback={null}>
          <RepositorySettingsDialog project={project.data} ownerId={owner.id} onClose={() => setSettingsProject(undefined)} />
        </Suspense>
      )}
      {project.isPending && <p role="status" className="text-sm text-muted-foreground">{cachedProject ? "Loading roadmap…" : "Loading project…"}</p>}
      {project.isError && !project.data && (
        <section className={cn(panel, "grid gap-3 p-5")}>
          {cachedProject ? <h2 className={panelTitle}>Roadmap temporarily unavailable</h2> : <h1 className={pageTitle}>{missing ? "Project not found" : "Could not load the project"}</h1>}
          {!missing && <><p role="alert" className="text-sm text-destructive">{project.error.message}</p><button type="button" className={subtleButton} onClick={() => void project.refetch()}>Try again</button></>}
        </section>
      )}
      {project.data?.roadmapMarkdown && <ExecutionPlanPanel key={`plan-${project.data.id}`} project={project.data} ownerId={owner.id} />}
      {project.data && (
        <div key={project.data.id} className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,21rem)]">
          <ProjectRoadmap project={project.data} ownerId={owner.id} />
          <PlannerHandoff project={project.data} ownerId={owner.id} />
        </div>
      )}
    </>
  );
}
