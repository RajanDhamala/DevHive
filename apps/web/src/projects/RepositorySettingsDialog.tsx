import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, X } from "lucide-react";
import { panelLink, subtleButton } from "../dashboard/styles";
import { loadProjectRepository, projectDetailKey, projectListKey, setProjectDestination, updateProjectRepository, type NewProjectDestination, type ProjectDetail } from "./api";

const field = "mt-1.5 min-h-10 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-ring";
const primaryButton = "min-h-9 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50";

function DestinationRepositoryForm({ canCreate, pending, error, onSave }: {
  canCreate: boolean;
  pending: boolean;
  error?: string;
  onSave: (destination: NewProjectDestination) => void;
}) {
  const [create, setCreate] = useState(canCreate);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    const creating = canCreate && create;
    onSave(creating ? {
      repository: {
        name: String(fields.get("name") ?? "").trim(),
        description: String(fields.get("description") ?? "").trim() || undefined,
        private: fields.get("visibility") !== "public",
      },
    } : { repositoryUrl: String(fields.get("url") ?? "").trim() });
  }

  return (
    <form onSubmit={submit} className="border-b border-border last:border-b-0">
      <fieldset disabled={pending} className="grid gap-4 px-5 py-5 sm:px-6">
        <p className="text-sm text-muted-foreground">Choose a {canCreate ? "GitHub" : "public GitHub"} repository you own to receive your changes.</p>
        {canCreate && (
          <label className="text-sm font-medium">
            Destination repository
            <select className={field} value={create ? "create" : "link"} onChange={(event) => setCreate(event.currentTarget.value === "create")}>
              <option value="create">Create on GitHub</option>
              <option value="link">Link existing</option>
            </select>
          </label>
        )}
        {canCreate && create ? (
          <>
            <label className="text-sm font-medium">
              Repository name
              <input name="name" className={field} maxLength={100} required />
            </label>
            <label className="text-sm font-medium">
              Description <span className="text-muted-foreground">(optional)</span>
              <textarea name="description" className={field} rows={2} maxLength={350} />
            </label>
            <label className="text-sm font-medium">
              Visibility
              <select name="visibility" className={field} defaultValue="private">
                <option value="private">Private</option>
                <option value="public">Public</option>
              </select>
            </label>
          </>
        ) : (
          <label className="text-sm font-medium">
            Destination GitHub URL
            <input name="url" type="url" className={field} placeholder="https://github.com/you/repository" maxLength={2048} required />
          </label>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <button type="submit" className={`${primaryButton} justify-self-end`}>
          {pending ? "Saving…" : canCreate && create ? "Create destination" : "Link destination"}
        </button>
      </fieldset>
    </form>
  );
}

export default function RepositorySettingsDialog({ project, ownerId, onClose }: { project: ProjectDetail; ownerId: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState<string>();
  const [deleting, setDeleting] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const canManage = project.repositoryManagement === "available";
  const chooseDestination = !project.destinationRepositoryUrl;
  const setupRequired = project.repositoryManagement === "setup-required" || project.repositoryManagement === "destination-setup-required";
  const queryClient = useQueryClient();
  const repository = useQuery({
    queryKey: [...projectListKey(ownerId), project.id, "repository", project.destinationRepositoryUrl],
    queryFn: ({ signal }) => loadProjectRepository(project.id, signal),
    enabled: canManage,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
    retry: false,
  });
  const change = useMutation({
    mutationFn: (input: { name: string } | { confirmation: string }) => updateProjectRepository(project.id, repository.data!, input),
    onSuccess: ({ project: updated }) => {
      queryClient.setQueryData(projectDetailKey(ownerId, project.id), updated);
      void queryClient.invalidateQueries({ queryKey: projectListKey(ownerId) });
      dialog.current?.close();
    },
  });
  const destination = useMutation({
    mutationFn: (input: NewProjectDestination) => setProjectDestination(project.id, input),
    onMutate: () => queryClient.cancelQueries({ queryKey: projectDetailKey(ownerId, project.id), exact: true }),
    onSuccess: (updated) => {
      queryClient.setQueryData(projectDetailKey(ownerId, project.id), updated);
      void queryClient.invalidateQueries({ queryKey: projectListKey(ownerId), exact: true });
    },
  });
  const nextName = name ?? repository.data?.name ?? "";

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!repository.data || change.isPending) return;
    if (deleting) {
      if (confirmation === repository.data.fullName) change.mutate({ confirmation });
    } else if (nextName.trim() && nextName.trim() !== repository.data.name) {
      change.mutate({ name: nextName.trim() });
    }
  }

  return (
    <dialog ref={dialog} onClose={onClose} onCancel={(event) => { if (change.isPending || destination.isPending) event.preventDefault(); }}
      aria-labelledby="repository-settings-title"
      className="fixed inset-0 m-auto h-fit max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/60">
      <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <h2 id="repository-settings-title" className="text-xl font-semibold tracking-tight">{deleting ? "Delete destination repository" : chooseDestination ? "Add destination repository" : "Repository settings"}</h2>
          {(repository.data?.fullName || project.destinationRepositoryUrl) && (
            <p className="mt-1 text-sm wrap-anywhere text-muted-foreground">{repository.data?.fullName ?? project.destinationRepositoryUrl}</p>
          )}
        </div>
        <button type="button" aria-label="Close repository settings" className={subtleButton} disabled={change.isPending || destination.isPending} onClick={() => dialog.current?.close()}><X size={17} aria-hidden="true" /></button>
      </header>

      {chooseDestination && <DestinationRepositoryForm canCreate={!setupRequired}
        pending={destination.isPending} error={destination.error?.message} onSave={(input) => destination.mutate(input)} />}
      {setupRequired && (
        <div className="grid gap-3 p-5 text-sm leading-relaxed text-muted-foreground sm:px-6">
          <p>To create, rename, or delete a destination on GitHub, use a fine-grained token with <strong className="text-foreground">Administration: Read and write</strong> access.</p>
          <p>Set <code className="wrap-anywhere text-foreground">GITHUB_REPOSITORY_TOKEN</code> in <code className="text-foreground">apps/api/.env</code>, then restart the API.</p>
          <a className={panelLink} href="https://github.com/settings/personal-access-tokens/new?name=DevHive&administration=write" target="_blank" rel="noreferrer">
            Create a GitHub token <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        </div>
      )}
      {canManage && repository.isPending && <p role="status" className="p-5 text-sm text-muted-foreground">Loading repository…</p>}
      {canManage && repository.isError && <p role="alert" className="p-5 text-sm text-destructive">{repository.error.message}</p>}
      {canManage && repository.data && !repository.isFetching && (
        <form onSubmit={submit}>
          <fieldset disabled={change.isPending} className="grid gap-4 px-5 py-5 sm:px-6">
            {deleting ? (
              <>
                <p className="text-sm text-muted-foreground">This deletes the repository on GitHub. Your DevHive project, roadmap, and any local checkout stay in place.</p>
                <label className="text-sm font-medium">
                  Type <span className="font-mono wrap-anywhere">{repository.data.fullName}</span> to confirm
                  <input className={field} value={confirmation} onChange={(event) => setConfirmation(event.currentTarget.value)} maxLength={140} autoComplete="off" spellCheck={false} required />
                </label>
              </>
            ) : (
              <label className="text-sm font-medium">
                Repository name
                <input className={field} value={nextName} onChange={(event) => setName(event.currentTarget.value)} maxLength={100} autoComplete="off" spellCheck={false} required />
              </label>
            )}
            {change.isError && <p role="alert" className="text-sm text-destructive">{change.error.message}</p>}
          </fieldset>
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-4 sm:px-6">
            {deleting ? (
              <button type="button" className={subtleButton} disabled={change.isPending} onClick={() => { setDeleting(false); setConfirmation(""); change.reset(); }}>Back</button>
            ) : (
              <button type="button" className={`${subtleButton} mr-auto text-destructive`} disabled={change.isPending} onClick={() => { setDeleting(true); change.reset(); }}>Delete repository…</button>
            )}
            <button type="submit" className={`min-h-9 rounded-lg px-3 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50 ${deleting ? "bg-red-700 hover:bg-red-800" : "bg-primary text-primary-foreground hover:opacity-90"}`}
              disabled={change.isPending || (deleting ? confirmation !== repository.data.fullName : !nextName.trim() || nextName.trim() === repository.data.name)}>
              {deleting ? (change.isPending ? "Deleting…" : "Delete on GitHub") : (change.isPending ? "Renaming…" : "Rename repository")}
            </button>
          </footer>
        </form>
      )}
    </dialog>
  );
}
