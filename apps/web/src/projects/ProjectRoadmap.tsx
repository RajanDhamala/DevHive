import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bot, ChevronDown, LoaderCircle, Map, Pencil, Plus, Sparkles } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { ApiError } from "../api";
import { clients } from "../agents/api";
import { emptyIcon, panel, panelTitle, subtleButton } from "../dashboard/styles";
import { cn } from "../lib/utils";
import { ProjectDocumentDialog, ProjectDocumentPreview } from "./ProjectDocumentDialog";
import { generateRoadmap, projectDetailKey, projectListKey, reviewRoadmapDraft, saveProjectRoadmap, type LocalPlanner, type ProjectDetail } from "./api";

const MarkdownPreview = lazy(() => import("../templates/MarkdownPreview"));
const roadmapLimit = 16_000;
const primaryButton = "inline-flex min-h-9 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50";
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function RoadmapGenerator({ project, ownerId }: { project: ProjectDetail; ownerId: string }) {
  const run = project.roadmapGeneration?.execution ? null : project.roadmapGeneration;
  const planning = project.roadmapGeneration?.execution && !project.roadmapGeneration.error;
  const [client, setClient] = useState<LocalPlanner>(run?.client ?? "codex");
  const queryClient = useQueryClient();
  const generate = useMutation({
    mutationFn: () => generateRoadmap(project.id, client, project.roadmapRevision),
    onSettled: () => queryClient.invalidateQueries({ queryKey: projectDetailKey(ownerId, project.id), exact: true }),
  });
  const active = run && !run.error ? run.client : generate.isPending ? client : null;
  const ready = project.checkoutStatus === "READY" && !!project.repositoryUrl;
  const error = generate.error?.message ?? (run?.client === client ? run.error : null);
  const saved = !!project.roadmapMarkdown;

  return (
    <div className={cn("flex flex-wrap items-center gap-3 px-4 sm:px-5",
      saved ? "justify-between border-b border-border py-4" : "min-h-56 flex-col justify-center py-8 text-center")}>
      {!saved && <span className={emptyIcon}><Map size={20} aria-hidden="true" /></span>}
      <div className={cn("grid gap-1.5", saved ? "min-w-48 flex-1" : "max-w-md")}>
        <p className="font-semibold" role="status">
          {active ? `${clients[active]} is drafting your roadmap…` : saved ? "Generate a new draft" : "No roadmap yet"}
        </p>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {active ? "You can leave this page. The draft will appear here for review."
            : !ready ? "Generation needs a ready GitHub checkout. You can still add a roadmap manually."
            : <>{clients[client]} uses your sign-in to review {saved ? "the saved roadmap, brief and" : "your brief and"} selected files. You decide whether to accept the draft.</>}
        </p>
      </div>
      <div className={cn("flex flex-wrap items-center gap-2", !saved && "justify-center")}>
        <label className="relative">
          <span className="sr-only">Roadmap planner</span>
          <select value={active ?? client} onChange={(event) => { setClient(event.target.value as LocalPlanner); generate.reset(); }}
            disabled={!!active || !ready || planning} className={cn(subtleButton, "cursor-pointer appearance-none pr-8")}>
            <option value="codex">Codex</option>
            <option value="claude-code">Claude Code</option>
          </select>
          <ChevronDown size={15} aria-hidden="true" className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground" />
        </label>
        <button type="button" className={primaryButton} disabled={!!active || !ready || planning} onClick={() => generate.mutate()}>
          {active ? <><LoaderCircle className="animate-spin" size={16} aria-hidden="true" /> Generating…</>
            : <><Sparkles size={16} aria-hidden="true" /> Generate roadmap</>}
        </button>
      </div>
      {!active && error && <p role="alert" className={cn("text-sm text-destructive", saved && "basis-full")}>{error}</p>}
    </div>
  );
}

function PlannerDraft({ project, ownerId, draft }: {
  project: ProjectDetail;
  ownerId: string;
  draft: NonNullable<ProjectDetail["roadmapDraft"]>;
}) {
  const [view, setView] = useState<"draft" | "current" | "discard">();
  const queryClient = useQueryClient();
  const stale = draft.revision !== project.roadmapRevision;
  const review = useMutation({
    mutationFn: (decision: "accept" | "discard") => reviewRoadmapDraft(project.id, draft.id, decision),
    onSuccess: () => {
      setView(undefined);
      void queryClient.invalidateQueries({ queryKey: projectListKey(ownerId), exact: true });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: projectDetailKey(ownerId, project.id) }),
  });
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-blue-50 px-4 py-4 sm:px-5 dark:bg-blue-950/30">
      <div className="flex min-w-0 items-start gap-2.5">
        <Bot size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-blue-700 dark:text-blue-300" />
        <div className="text-sm">
          <p className="font-semibold">Roadmap draft ready</p>
          <p className="mt-1 wrap-anywhere text-muted-foreground">{draft.agentName} · <time dateTime={draft.createdAt}>{dateFormat.format(new Date(draft.createdAt))}</time></p>
        </div>
      </div>
      <button type="button" className={primaryButton} disabled={review.isPending} aria-haspopup="dialog" onClick={() => setView("draft")}>Review draft</button>
      {view && (
        <ProjectDocumentDialog title="Roadmap draft" busy={review.isPending} onClose={() => { setView(undefined); review.reset(); }}>
          {project.roadmapMarkdown && (
            <div className="flex shrink-0 gap-2 border-b border-border px-5 py-3 sm:px-7">
              {(["draft", "current"] as const).map((tab) => (
                <button key={tab} type="button" aria-pressed={view === tab || (view === "discard" && tab === "draft")}
                  className={cn(subtleButton, "aria-pressed:border-primary aria-pressed:text-blue-700 dark:aria-pressed:text-blue-300")}
                  disabled={review.isPending} onClick={() => setView(tab)}>{tab === "draft" ? "Proposed" : "Current"}</button>
              ))}
            </div>
          )}
          <ProjectDocumentPreview key={view === "current" ? "current" : "draft"} label="Roadmap content"
            markdown={view === "current" ? project.roadmapMarkdown : draft.markdown} />
          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4 sm:px-7">
            {review.isError && <p role="alert" className="basis-full text-sm text-destructive">{review.error.message}</p>}
            <p className="min-w-0 flex-1 basis-52 text-sm text-muted-foreground">
              {view === "discard" ? "Discard this proposal permanently?" : stale ? "The roadmap has changed. Discard this draft and request a new one."
                : view === "current" ? "This is the saved roadmap." : project.roadmapMarkdown ? "Accepting replaces the saved roadmap." : "Accepting saves this as your roadmap."}
            </p>
            <div className="flex flex-wrap gap-2">
              {view === "current" ? (
                <button type="button" className={subtleButton} onClick={() => setView("draft")}>Back to draft</button>
              ) : view === "discard" ? (
                <>
                  <button type="button" className={subtleButton} disabled={review.isPending} onClick={() => setView("draft")}>Cancel</button>
                  <button type="button" className={cn(primaryButton, "bg-red-700 text-white")} disabled={review.isPending} onClick={() => review.mutate("discard")}>Confirm discard</button>
                </>
              ) : (
                <>
                  <button type="button" className={subtleButton} disabled={review.isPending} onClick={() => setView("discard")}>Discard</button>
                  <button type="button" className={primaryButton} disabled={stale || review.isPending} onClick={() => review.mutate("accept")}>Accept draft</button>
                </>
              )}
            </div>
          </footer>
        </ProjectDocumentDialog>
      )}
    </div>
  );
}

export function ProjectRoadmap({ project, ownerId }: { project: ProjectDetail; ownerId: string }) {
  const [draft, setDraft] = useState<{ markdown: string; revision: number }>();
  const queryClient = useQueryClient();
  const key = projectDetailKey(ownerId, project.id);
  const save = useMutation({
    mutationFn: ({ markdown, revision }: NonNullable<typeof draft>) => saveProjectRoadmap(project.id, markdown, revision),
    onMutate: () => queryClient.cancelQueries({ queryKey: key, exact: true }),
    onSuccess: (updated) => {
      queryClient.setQueryData(key, updated);
      setDraft(undefined);
      void queryClient.invalidateQueries({ queryKey: projectListKey(ownerId), exact: true });
    },
    onError: async (error) => {
      if (error instanceof ApiError && error.status === 409) {
        await queryClient.invalidateQueries({ queryKey: key, exact: true });
      }
    },
  });
  const exceedsLimit = draft !== undefined && draft.markdown.length > roadmapLimit;
  const conflict = save.error instanceof ApiError && save.error.status === 409;
  const canSave = draft && draft.markdown.trim() && draft.markdown !== project.roadmapMarkdown && !exceedsLimit && !save.isPending && !conflict;

  function openEditor() {
    save.reset();
    setDraft({ markdown: project.roadmapMarkdown ?? "", revision: project.roadmapRevision });
  }

  return (
    <section aria-labelledby="roadmap-title" className={panel}>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-2.5">
          <Map size={18} className="text-muted-foreground" aria-hidden="true" />
          <h2 id="roadmap-title" className={panelTitle}>Roadmap</h2>
        </div>
        {!draft && (
          <button type="button" className={subtleButton} onClick={openEditor}>
            {project.roadmapMarkdown ? <><Pencil size={15} aria-hidden="true" /> Edit roadmap</> : <><Plus size={16} aria-hidden="true" /> Add roadmap</>}
          </button>
        )}
      </header>

      {!draft && (project.roadmapDraft
        ? <PlannerDraft key={project.roadmapDraft.id} project={project} ownerId={ownerId} draft={project.roadmapDraft} />
        : <RoadmapGenerator project={project} ownerId={ownerId} />)}
      {draft ? (
        <form className="grid gap-3 p-4 sm:p-5" onSubmit={(event) => {
          event.preventDefault();
          if (canSave) save.mutate(draft);
        }}>
          <label className="grid gap-1.5 text-sm font-medium">
            Roadmap Markdown
            <textarea
              autoFocus
              spellCheck={false}
              readOnly={save.isPending}
              value={draft.markdown}
              onChange={(event) => setDraft({ ...draft, markdown: event.currentTarget.value })}
              className="min-h-64 w-full resize-y rounded-lg border border-border bg-background p-3 font-mono text-sm leading-relaxed focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
              placeholder="Paste the planner’s Markdown roadmap."
            />
          </label>
          <p className={cn("text-xs tabular-nums text-muted-foreground", exceedsLimit && "text-destructive")}>
            {draft.markdown.length.toLocaleString()} / {roadmapLimit.toLocaleString()} characters
          </p>
          {exceedsLimit && <p role="alert" className="text-sm text-destructive">Shorten the roadmap to 16,000 characters or fewer before saving.</p>}
          {save.isError && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className={subtleButton} disabled={save.isPending} onClick={() => setDraft(undefined)}>Cancel</button>
            <button type="submit" className={primaryButton} disabled={!canSave}>{save.isPending ? "Saving…" : "Save roadmap"}</button>
          </div>
        </form>
      ) : project.roadmapMarkdown ? (
        <div className="grid gap-4 p-4 sm:p-5">
          {project.roadmapUpdatedAt && (
            <p className="text-xs text-muted-foreground">Updated <time dateTime={project.roadmapUpdatedAt}>{dateFormat.format(new Date(project.roadmapUpdatedAt))}</time></p>
          )}
          <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Loading roadmap…</p>}>
            <MarkdownPreview markdown={project.roadmapMarkdown} />
          </Suspense>
        </div>
      ) : null}
    </section>
  );
}
