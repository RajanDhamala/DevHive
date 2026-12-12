import { useMutation } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { subtleButton } from "../dashboard/styles";
import { cn } from "../lib/utils";

export const primaryButton = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-primary px-3.5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50";
export const field = "mt-1.5 block min-h-10 w-full min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-sm font-normal focus-visible:outline-2 focus-visible:outline-ring";
export const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function ConnectionDialog({ title, busy, onClose, children, actions, large }: {
  title: string;
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
  actions?: ReactNode;
  large?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
    }
  }, []);

  return (
    <dialog ref={ref} aria-labelledby={titleId} onClose={onClose} onCancel={(event) => { if (busy) event.preventDefault(); }}
      className={cn("fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-hidden rounded-2xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/60",
        large && "h-[min(100dvh-2rem,34rem)] max-w-xl")}>
      <div className="flex h-full max-h-[calc(100dvh-2rem-2px)] flex-col">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
          <h2 id={titleId} className="text-xl font-semibold tracking-tight">{title}</h2>
          <button type="button" className={subtleButton} aria-label="Close dialog" disabled={busy} onClick={() => ref.current?.close()}>
            <X size={17} aria-hidden="true" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 text-sm sm:px-6">{children}</div>
        <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-4 sm:px-6">
          <button type="button" className={actions ? subtleButton : primaryButton} disabled={busy} onClick={() => ref.current?.close()}>
            {actions ? "Cancel" : "Done"}
          </button>
          {actions}
        </footer>
      </div>
    </dialog>
  );
}

export function RemoveAccess({ label, description, onRemove, disabled }: {
  label: string;
  description: ReactNode;
  onRemove: () => Promise<void>;
  disabled?: boolean;
}) {
  const [confirm, setConfirm] = useState(false);
  const remove = useMutation({ mutationFn: onRemove });
  return (
    <>
      <button type="button" className={cn(subtleButton, "text-destructive")} disabled={disabled} onClick={() => setConfirm(true)} aria-haspopup="dialog">
        {label}
      </button>
      {confirm && (
        <ConnectionDialog title={`${label}?`} busy={remove.isPending} onClose={() => { setConfirm(false); remove.reset(); }}
          actions={<button type="button" disabled={remove.isPending} className={cn(primaryButton, "bg-red-700 text-white")}
            onClick={() => remove.mutate(undefined, { onSuccess: () => setConfirm(false) })}>{remove.isPending ? "Removing…" : label}</button>}>
          <p className="leading-relaxed wrap-anywhere">{description}</p>
          {remove.isError && <p role="alert" className="mt-3 text-destructive">{remove.error.message}</p>}
        </ConnectionDialog>
      )}
    </>
  );
}
