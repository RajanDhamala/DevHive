import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, X } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ApiError } from "../api";
import { subtleButton } from "../dashboard/styles";
import { projectDetailKey, projectListKey, saveProjectBrief, type ProjectDetail } from "./api";

const MarkdownPreview = lazy(() => import("../templates/MarkdownPreview"));
const briefLimit = 10_000;

export default function ProjectBriefDialog({ project, ownerId, onClose }: { project: ProjectDetail; ownerId: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<{ markdown: string; original: string | null }>();
  const queryClient = useQueryClient();
  const key = projectDetailKey(ownerId, project.id);
  const save = useMutation({
    mutationFn: ({ markdown, original }: NonNullable<typeof draft>) => saveProjectBrief(project.id, markdown, original),
    onMutate: () => queryClient.cancelQueries({ queryKey: key, exact: true }),
    onSuccess: (updated) => {
      queryClient.setQueryData<ProjectDetail>(key, (current) => current
        ? { ...current, instructions: updated.instructions, updatedAt: updated.updatedAt }
        : updated);
      setDraft(undefined);
      void queryClient.invalidateQueries({ queryKey: projectListKey(ownerId), exact: true });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: key, exact: true });
      }
    },
  });
  const content = draft?.markdown.trim();
  const exceedsLimit = content !== undefined && content.length > briefLimit;
  const conflict = save.error instanceof ApiError && save.error.status === 409;
  const canSave = draft && (content || null) !== draft.original && !exceedsLimit && !conflict && !save.isPending;

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="project-brief-title"
      onCancel={(event) => { if (save.isPending) event.preventDefault(); }}
      className="fixed inset-0 m-auto h-[min(calc(100dvh-2rem),44rem)] max-h-none w-[calc(100%-2rem)] max-w-[60rem] overflow-hidden rounded-2xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/60">
      <div className="flex h-full flex-col">
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-border px-5 py-4 sm:px-7">
          <h2 id="project-brief-title" className="text-xl font-semibold tracking-tight">Project brief</h2>
          <div className="flex items-center gap-2">
            {!draft && <button type="button" className={subtleButton} onClick={() => {
              save.reset();
              setDraft({ markdown: project.instructions ?? "", original: project.instructions });
            }}>
              <Pencil size={15} aria-hidden="true" /> Edit brief
            </button>}
            <button type="button" aria-label="Close project brief" className={subtleButton} disabled={save.isPending} onClick={() => dialog.current?.close()}>
              <X size={17} aria-hidden="true" />
            </button>
          </div>
        </header>
        {draft ? (
          <form className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-5 py-5 sm:px-7" onSubmit={(event) => {
            event.preventDefault();
            if (canSave) save.mutate(draft);
          }}>
            <label className="flex min-h-40 flex-1 flex-col gap-2 text-sm font-medium">
              Brief Markdown
              <textarea autoFocus spellCheck={false} readOnly={save.isPending} value={draft.markdown}
                onChange={(event) => setDraft({ ...draft, markdown: event.currentTarget.value })}
                className="min-h-0 w-full flex-1 resize-none rounded-lg border border-border bg-background p-3 font-mono text-sm leading-relaxed focus-visible:outline-2 focus-visible:outline-ring"
                placeholder="Describe what the planner should investigate and what you want the roadmap to cover." />
            </label>
            <p className="text-xs text-muted-foreground">{(content?.length ?? 0).toLocaleString()} / {briefLimit.toLocaleString()} characters</p>
            {exceedsLimit && <p role="alert" className="text-sm text-destructive">Shorten the brief to 10,000 characters or fewer.</p>}
            {save.isError && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
            <div className="flex shrink-0 justify-end gap-2">
              <button type="button" className={subtleButton} disabled={save.isPending} onClick={() => setDraft(undefined)}>Cancel</button>
              <button type="submit" disabled={!canSave}
                className="min-h-9 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50">
                {save.isPending ? "Saving…" : "Save brief"}
              </button>
            </div>
          </form>
        ) : (
          <div role="region" aria-label="Brief content" tabIndex={0}
            className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain px-5 py-5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-7">
            {project.instructions ? (
              <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Loading Markdown…</p>}>
                <MarkdownPreview markdown={project.instructions} />
              </Suspense>
            ) : <p className="text-sm text-muted-foreground">No project brief yet.</p>}
          </div>
        )}
      </div>
    </dialog>
  );
}
