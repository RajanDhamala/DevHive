import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Map, Pencil, Plus } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { ApiError } from "../api";
import { emptyIcon, panel, panelTitle, subtleButton } from "../dashboard/styles";
import { cn } from "../lib/utils";
import { projectDetailKey, projectListKey, saveProjectRoadmap, type ProjectDetail } from "./api";

const MarkdownPreview = lazy(() => import("../templates/MarkdownPreview"));
const roadmapLimit = 16_000;
const primaryButton = "inline-flex min-h-9 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50";
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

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
          <button type="button" className={project.roadmapMarkdown ? subtleButton : primaryButton} onClick={openEditor}>
            {project.roadmapMarkdown ? <><Pencil size={15} aria-hidden="true" /> Edit roadmap</> : <><Plus size={16} aria-hidden="true" /> Add roadmap</>}
          </button>
        )}
      </header>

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
      ) : (
        <div className="flex min-h-48 flex-col items-center justify-center gap-2 px-5 py-8 text-center">
          <span className={emptyIcon}><Map size={20} aria-hidden="true" /></span>
          <p className="font-semibold">No roadmap yet</p>
          <p className="text-sm text-muted-foreground">Review the repository with a planner, then paste its Markdown here.</p>
        </div>
      )}
    </section>
  );
}
