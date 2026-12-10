import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CodeXml, Eye, FileText, Save, X } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState, type RefObject } from "react";
import { ApiError } from "../api";
import { subtleButton } from "../dashboard/styles";
import { cn } from "../lib/utils";
import { createTemplate, maxTemplateBytes, saveTemplate, templateListKey, templateQuery, type Template, type TemplateSummary } from "./api";

const MarkdownPreview = lazy(() => import("./MarkdownPreview"));
const encoder = new TextEncoder();
const viewButton = cn(subtleButton, "aria-pressed:border-ring aria-pressed:bg-muted aria-pressed:text-foreground");
const detailInput = "mt-1.5 min-h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring";

function TemplateEditor({ ownerId, template, canClose, onClose }: {
  ownerId: string;
  template?: Template;
  canClose: RefObject<boolean>;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(template);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [draft, setDraft] = useState(template?.markdown ?? "");
  const [editing, setEditing] = useState(!template);
  const [showSaved, setShowSaved] = useState(false);
  const bytes = encoder.encode(draft).byteLength;
  const exceedsLimit = bytes > maxTemplateBytes;
  const dirty = saved ? draft !== saved.markdown : Boolean(name || description || draft);
  const save = useMutation({
    mutationFn: () => saved ? saveTemplate(saved.id, draft, saved.revision) : createTemplate({ name, description, markdown: draft }),
    onSuccess: async (next) => {
      queryClient.setQueryData(templateQuery(ownerId, next.id).queryKey, next);
      if (!saved) {
        await queryClient.invalidateQueries({ queryKey: templateListKey(ownerId), exact: true });
        onClose();
        return;
      }
      setSaved(next);
      setDraft(next.markdown);
      setShowSaved(true);
    },
  });
  const refresh = useMutation({
    mutationFn: (id: string) => queryClient.fetchQuery(templateQuery(ownerId, id)),
    onSuccess: (next) => {
      setSaved(next);
      setDraft(next.markdown);
      save.reset();
    },
  });
  const conflict = save.error instanceof ApiError && save.error.status === 412;
  const busy = save.isPending || refresh.isPending;
  const canSave = dirty && !busy && !exceedsLimit && !conflict && Boolean(draft.trim()) && Boolean(saved || name.trim());

  useEffect(() => {
    canClose.current = !busy && !dirty;
    return () => { canClose.current = true; };
  }, [busy, canClose, dirty]);

  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      if (canSave) save.mutate();
    }}>
      {!saved && (
        <div className="grid gap-4 border-b border-border px-5 py-4 sm:grid-cols-2 sm:px-7">
          <label className="block text-sm font-medium">
            Template name
            <input className={detailInput} value={name} onChange={(event) => setName(event.currentTarget.value)} maxLength={120} required readOnly={busy} />
          </label>
          <label className="block text-sm font-medium">
            Description <span className="ml-1 text-xs font-normal text-muted-foreground">Optional</span>
            <input className={detailInput} value={description} onChange={(event) => setDescription(event.currentTarget.value)} maxLength={240} readOnly={busy} />
          </label>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3 sm:px-7">
        <div className="flex gap-1.5" role="group" aria-label="Template view">
          <button type="button" aria-pressed={!editing} className={viewButton} onClick={() => setEditing(false)}><Eye size={16} aria-hidden="true" /> Preview</button>
          <button type="button" aria-pressed={editing} className={viewButton} onClick={() => setEditing(true)}><CodeXml size={16} aria-hidden="true" /> Edit Markdown</button>
        </div>
        <span className={cn("text-xs tabular-nums", exceedsLimit ? "text-destructive" : "text-muted-foreground")}>
          {bytes.toLocaleString()} bytes / 4 MiB
        </span>
      </div>

      <div className="px-5 py-4 sm:px-7">
        {editing ? (
          <textarea
            aria-label="Template Markdown"
            autoFocus={Boolean(saved)}
            spellCheck={false}
            value={draft}
            placeholder="## Goal"
            readOnly={busy}
            onChange={(event) => { setDraft(event.currentTarget.value); setShowSaved(false); }}
            className="block h-[clamp(12rem,46dvh,30rem)] w-full resize-y rounded-lg border border-border bg-background p-4 font-mono text-sm leading-relaxed text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
          />
        ) : (
          <div className="min-h-[clamp(12rem,46dvh,30rem)] rounded-lg border border-border bg-background p-4">
            <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Loading preview…</p>}>
              {draft.trim() ? <MarkdownPreview markdown={draft} /> : <p className="text-sm text-muted-foreground">Enter Markdown to preview it here.</p>}
            </Suspense>
          </div>
        )}
        {exceedsLimit && <p role="alert" className="mt-3 text-sm text-destructive">Shorten the Markdown to 4 MiB or less to save it.</p>}
        {save.isError && <p role="alert" className="mt-3 text-sm text-destructive">{save.error.message}</p>}
        {refresh.isError && <p role="alert" className="mt-3 text-sm text-destructive">{refresh.error.message}</p>}
      </div>

      <footer className="sticky bottom-0 flex flex-wrap items-center gap-2.5 border-t border-border bg-card px-5 py-4 sm:px-7">
        <p className="mr-auto text-sm text-muted-foreground" role="status">{dirty ? "Unsaved changes" : showSaved ? "Template saved" : ""}</p>
        {conflict && saved && <button type="button" className={subtleButton} disabled={busy} onClick={() => refresh.mutate(saved.id)}>Discard draft and reload</button>}
        <button type="button" className={subtleButton} disabled={busy} onClick={onClose}>{dirty ? "Discard changes" : saved ? "Close" : "Cancel"}</button>
        <button
          className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
          type="submit"
          disabled={!canSave}
        >
          <Save size={16} aria-hidden="true" /> {save.isPending ? "Saving…" : saved ? "Save changes" : "Create template"}
        </button>
      </footer>
    </form>
  );
}

export function TemplateDialog({ ownerId, summary, onClose }: { ownerId: string; summary?: TemplateSummary; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canClose = useRef(true);
  const template = useQuery({ ...templateQuery(ownerId, summary?.id ?? ""), enabled: Boolean(summary), refetchOnWindowFocus: false });
  const loading = Boolean(summary) && (template.isPending || (template.isFetching && !template.isFetchedAfterMount));

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="template-title"
      onClose={onClose}
      onCancel={(event) => { if (!canClose.current) event.preventDefault(); }}
      className="fixed inset-0 m-auto h-fit max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-[56rem] overflow-y-auto overscroll-contain rounded-2xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/60 sm:max-h-[calc(100dvh-3rem)] sm:w-[calc(100%-3rem)]"
    >
      <header className="flex items-start gap-3.5 border-b border-border px-5 py-5 sm:px-7">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"><FileText size={22} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <h2 id="template-title" className="text-xl font-semibold tracking-tight wrap-anywhere sm:text-2xl">{summary?.name ?? "New template"}</h2>
          {(summary?.description || !summary) && <p className="mt-1 text-sm wrap-anywhere text-muted-foreground">{summary?.description ?? "Write reusable project instructions in Markdown."}</p>}
        </div>
        {summary && (loading || !template.data) && (
          <button type="button" aria-label="Close template" className={subtleButton} onClick={() => dialog.current?.close()}><X size={17} aria-hidden="true" /></button>
        )}
      </header>
      {loading && <p role="status" className="p-5 text-sm text-muted-foreground">Loading template…</p>}
      {!template.data && template.isError && (
        <div className="grid gap-3 p-5 text-sm">
          <p role="alert" className="text-destructive">{template.error.message}</p>
          <button type="button" className={subtleButton} onClick={() => void template.refetch()}>Try again</button>
        </div>
      )}
      {(!summary || (!loading && template.data)) && <TemplateEditor ownerId={ownerId} template={template.data} canClose={canClose} onClose={() => dialog.current?.close()} />}
    </dialog>
  );
}
