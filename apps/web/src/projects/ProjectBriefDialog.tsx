import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { useState } from "react";
import { ApiError } from "../api";
import { subtleButton } from "../dashboard/styles";
import { ProjectDocumentDialog, ProjectDocumentPreview } from "./ProjectDocumentDialog";
import { projectDetailKey, projectListKey, saveProjectBrief, type ProjectDetail } from "./api";

const briefLimit = 10_000;

export default function ProjectBriefDialog({ project, ownerId, onClose }: { project: ProjectDetail; ownerId: string; onClose: () => void }) {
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

  return (
    <ProjectDocumentDialog title="Project brief" onClose={onClose} busy={save.isPending}
      actions={!draft && (
        <button type="button" className={subtleButton} onClick={() => {
          save.reset();
          setDraft({ markdown: project.instructions ?? "", original: project.instructions });
        }}>
          <Pencil size={15} aria-hidden="true" /> Edit brief
        </button>
      )}>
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
        <ProjectDocumentPreview label="Brief content" markdown={project.instructions} emptyMessage="No project brief yet." />
      )}
    </ProjectDocumentDialog>
  );
}
