import { X } from "lucide-react";
import { lazy, Suspense, useEffect, useId, useRef, type ReactNode } from "react";
import { subtleButton } from "../dashboard/styles";

const MarkdownPreview = lazy(() => import("../templates/MarkdownPreview"));

type ProjectDocumentDialogProps = {
  title: string;
  actions?: ReactNode;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
};

export function ProjectDocumentDialog({ title, actions, busy, onClose, children }: ProjectDocumentDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby={titleId}
      onCancel={(event) => { if (busy) event.preventDefault(); }}
      className="fixed inset-0 m-auto h-[min(calc(100dvh-2rem),44rem)] max-h-none w-[calc(100%-2rem)] max-w-[60rem] overflow-hidden rounded-2xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/60">
      <div className="flex h-full flex-col">
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-border px-5 py-4 sm:px-7">
          <h2 id={titleId} className="text-xl font-semibold tracking-tight">{title}</h2>
          <div className="flex shrink-0 items-center gap-2">
            {actions}
            <button type="button" aria-label={`Close ${title.toLowerCase()}`} className={subtleButton} disabled={busy} onClick={() => dialog.current?.close()}>
              <X size={17} aria-hidden="true" />
            </button>
          </div>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function ProjectDocumentPreview({ label, markdown, emptyMessage }: { label: string; markdown: string | null; emptyMessage?: string }) {
  return (
    <div role="region" aria-label={label} tabIndex={0}
      className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain px-5 py-5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-7">
      {markdown ? (
        <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Loading Markdown…</p>}>
          <MarkdownPreview markdown={markdown} />
        </Suspense>
      ) : <p className="text-sm text-muted-foreground">{emptyMessage}</p>}
    </div>
  );
}
