import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowUpRight, Clipboard, FileText, Folder, GitBranch, Settings2 } from "lucide-react";
import { lazy, Suspense, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { ApiError } from "../api";
import { useDashboard } from "../dashboard/DashboardLayout";
import { navigation } from "../dashboard/navigation";
import { emptyIcon, pageTitle, panel, panelLink, panelTitle, subtleButton } from "../dashboard/styles";
import { cn } from "../lib/utils";
import { ProjectRoadmap } from "../projects/ProjectRoadmap";
import { ProjectWorkspace } from "../projects/ProjectWorkspace";
import { isTransientProjectError, projectListKey, projectStatuses, useProject, type Project, type ProjectDetail } from "../projects/api";

const MarkdownPreview = lazy(() => import("../templates/MarkdownPreview"));
const ProjectBriefDialog = lazy(() => import("../projects/ProjectBriefDialog"));
const RepositorySettingsDialog = lazy(() => import("../projects/RepositorySettingsDialog"));

function ProjectMarkdown({ markdown }: { markdown: string }) {
  return (
    <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Loading Markdown…</p>}>
      <MarkdownPreview markdown={markdown} />
    </Suspense>
  );
}

function PlannerHandoff({ project, ownerId }: { project: ProjectDetail; ownerId: string }) {
  const source = useRef<HTMLDetailsElement>(null);
  const [message, setMessage] = useState("");
  const [showSource, setShowSource] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const [briefOpen, setBriefOpen] = useState(false);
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
  ].join("\n") : null;

  async function copyPrompt() {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setMessage("Planner prompt copied.");
    } catch {
      setShowSource(true);
      if (source.current) source.current.open = true;
      setMessage("Select and copy the planner prompt below.");
    }
  }

  return (
    <aside className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-4">
      <ProjectWorkspace project={project} ownerId={ownerId} />
      <section aria-labelledby="planner-title" className={cn(panel, "grid gap-3 p-4 sm:p-5")}>
        <h2 id="planner-title" className={panelTitle}>Planner handoff</h2>
        {prompt ? (
          <>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Open Codex or Claude Code in a checkout it can read and paste the prompt. Save the Markdown it returns in Roadmap.
            </p>
            <button type="button" className={subtleButton} onClick={() => void copyPrompt()}><Clipboard size={16} aria-hidden="true" /> Copy planner prompt</button>
            {message && <p role="status" className="text-xs text-muted-foreground">{message}</p>}
            <details ref={source} className="min-w-0 text-sm" onToggle={(event) => setPromptOpen(event.currentTarget.open)}>
              <summary className="cursor-pointer font-medium text-muted-foreground">Preview prompt</summary>
              {promptOpen && <div className="mt-2 max-h-96 overflow-auto rounded-lg border border-border bg-background p-3">
                {showSource ? (
                  <textarea aria-label="Planner prompt" value={prompt} readOnly rows={10} className="w-full resize-y bg-background font-mono text-xs leading-relaxed focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring" />
                ) : <ProjectMarkdown markdown={prompt} />}
              </div>}
            </details>
          </>
        ) : <p className="text-sm text-muted-foreground">A repository URL is required to prepare a review prompt.</p>}
      </section>
      <button type="button" className={cn(subtleButton, "w-full px-4")} aria-haspopup="dialog" onClick={() => setBriefOpen(true)}>
        <FileText size={16} aria-hidden="true" /> Open project brief
      </button>
      {briefOpen && (
        <Suspense fallback={null}>
          <ProjectBriefDialog project={project} ownerId={ownerId} onClose={() => setBriefOpen(false)} />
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
      {project.data && (
        <div key={project.data.id} className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,21rem)]">
          <ProjectRoadmap project={project.data} ownerId={owner.id} />
          <PlannerHandoff project={project.data} ownerId={owner.id} />
        </div>
      )}
    </>
  );
}
