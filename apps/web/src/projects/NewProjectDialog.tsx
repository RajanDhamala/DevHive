import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, FolderPlus, Plus, X } from "lucide-react";
import { subtleButton } from "../dashboard/styles";
import { templateQuery, useTemplates } from "../templates/api";
import { createProject, projectListKey } from "./api";

const fieldClass = "min-h-10 w-full rounded-lg border border-border px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring";
const detailFieldClass = `${fieldClass} mt-1.5 bg-background`;
const optionalClass = "ml-1 text-xs font-normal text-muted-foreground";
const instructionsLimit = 10000;

export function NewProjectDialog({ ownerId, initialTemplateId, onClose, onCreated }: {
  ownerId: string;
  initialTemplateId?: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const repositoryRef = useRef<HTMLInputElement>(null);
  const instructionsRef = useRef<HTMLTextAreaElement>(null);
  const [createRepository, setCreateRepository] = useState(false);
  const [title, setTitle] = useState("");
  const [repositoryUrl, setRepositoryUrl] = useState("");
  const [repositoryName, setRepositoryName] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [privateRepository, setPrivateRepository] = useState(true);
  const [editedInstructions, setEditedInstructions] = useState<string | null>(null);
  const [templateId, setTemplateId] = useState("");
  const queryClient = useQueryClient();
  const templates = useTemplates(ownerId);
  const initialTemplate = useQuery({
    ...templateQuery(ownerId, initialTemplateId ?? ""),
    enabled: Boolean(initialTemplateId),
    refetchOnWindowFocus: false,
  });
  const loadingInitial = Boolean(initialTemplateId) && (initialTemplate.isPending || (initialTemplate.isFetching && !initialTemplate.isFetchedAfterMount));
  const instructions = editedInstructions ?? initialTemplate.data?.markdown ?? "";
  const instructionsTooLong = instructions.trim().length > instructionsLimit;
  const insertion = useMutation({
    mutationFn: (id: string) => queryClient.fetchQuery(templateQuery(ownerId, id)),
    onSuccess: (template) => {
      setEditedInstructions((current) => {
        const existing = (current ?? initialTemplate.data?.markdown ?? "").trimEnd();
        return existing ? `${existing}\n\n${template.markdown}` : template.markdown;
      });
      setTemplateId("");
      instructionsRef.current?.focus();
    },
  });
  const creation = useMutation({
    mutationFn: createProject,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: projectListKey(ownerId) });
      onCreated();
      dialogRef.current?.close();
    },
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
      repositoryRef.current?.focus();
    }
  }, []);

  const canCreate = !creation.isPending && !loadingInitial && !insertion.isPending && !instructionsTooLong;
  const suggestedName = title.trim().toLowerCase().replace(/[^a-z0-9_.-]+/g, "-").replace(/^[.-]+|[.-]+$/g, "").slice(0, 100);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCreate) return;
    creation.mutate(createRepository
      ? { name: title.trim(), instructions, referenceRepositoryUrl: repositoryUrl.trim() || undefined, repository: { name: (repositoryName ?? suggestedName).trim(), description: description.trim() || undefined, private: privateRepository } }
      : { name: title.trim() || undefined, repositoryUrl, instructions });
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="new-project-title"
      aria-describedby="new-project-description"
      onClose={onClose}
      onCancel={(event) => { if (creation.isPending) event.preventDefault(); }}
      className="fixed inset-0 m-auto h-fit max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-[56rem] overflow-y-auto overscroll-contain rounded-2xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/60 sm:max-h-[calc(100dvh-3rem)] sm:w-[calc(100%-3rem)]"
    >
      <header className="flex items-start gap-3.5 border-b border-border px-5 py-5 sm:px-7 sm:py-6">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
          <FolderPlus size={22} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="new-project-title" className="text-2xl leading-tight font-semibold tracking-tight">New project</h2>
          <p id="new-project-description" className="mt-1 text-sm text-muted-foreground">Link an existing repository or create one on GitHub.</p>
        </div>
        <button
          type="button"
          aria-label="Close dialog"
          className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
          disabled={creation.isPending}
          onClick={() => dialogRef.current?.close()}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <form onSubmit={submit}>
        <fieldset disabled={creation.isPending} className="grid min-w-0 gap-6 px-5 py-5 sm:px-7 sm:py-6 md:grid-cols-[minmax(0,0.84fr)_minmax(0,1.16fr)] md:gap-7">
          <div className="grid content-start gap-5">
            <fieldset className="min-w-0">
              <legend className="mb-1.5 text-sm font-medium">Repository</legend>
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-background p-1">
                {[
                  { create: false, label: "Link reference" },
                  { create: true, label: "Create on GitHub" },
                ].map(({ create, label }) => (
                  <label key={label} className="cursor-pointer">
                    <input type="radio" name="repositoryMode" className="peer sr-only" checked={createRepository === create}
                      onChange={() => { setCreateRepository(create); creation.reset(); }} />
                    <span className="grid min-h-9 place-items-center rounded-md px-1.5 text-center text-xs font-medium text-muted-foreground peer-checked:bg-muted peer-checked:text-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-ring sm:text-sm">{label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            {!createRepository && (
              <label className="block text-sm font-medium">
                Reference repository URL <span className={optionalClass}>Required</span>
                <input ref={repositoryRef} type="url" name="repositoryUrl" className={detailFieldClass} placeholder="https://github.com/you/repository" maxLength={2048} value={repositoryUrl} onChange={(event) => setRepositoryUrl(event.currentTarget.value)} required />
              </label>
            )}
            <label className="block text-sm font-medium">
              Project title <span className={optionalClass}>{createRepository ? "Required" : "Optional"}</span>
              <input name="name" className={detailFieldClass} placeholder={createRepository ? "My project" : "Use the repository name"} maxLength={120} required={createRepository} value={title} onChange={(event) => setTitle(event.currentTarget.value)} />
            </label>
            {createRepository && (
              <>
                <label className="block text-sm font-medium">
                  Repository name <span className={optionalClass}>Required</span>
                  <input name="repositoryName" className={detailFieldClass} placeholder="my-project" maxLength={100} required value={repositoryName ?? suggestedName} onChange={(event) => setRepositoryName(event.currentTarget.value)} />
                </label>
                <label className="block text-sm font-medium">
                  Repository description <span className={optionalClass}>Optional</span>
                  <textarea name="description" className={detailFieldClass} rows={2} maxLength={350} value={description} onChange={(event) => setDescription(event.currentTarget.value)} />
                </label>
                <label className="block text-sm font-medium">
                  Visibility
                  <select className={detailFieldClass} value={privateRepository ? "private" : "public"} onChange={(event) => setPrivateRepository(event.currentTarget.value === "private")}>
                    <option value="private">Private</option>
                    <option value="public">Public</option>
                  </select>
                </label>
                <label className="block text-sm font-medium">
                  Reference repository URL <span className={optionalClass}>Optional</span>
                  <input type="url" className={detailFieldClass} placeholder="https://github.com/owner/repository" maxLength={2048} value={repositoryUrl} onChange={(event) => setRepositoryUrl(event.currentTarget.value)} />
                </label>
              </>
            )}
          </div>

          <div className="flex min-w-0 flex-col rounded-xl border border-border bg-background p-3.5 sm:p-4">
            <label htmlFor="project-instructions" className="flex items-center gap-2 text-sm font-semibold">
              <FileText size={17} className="text-muted-foreground" aria-hidden="true" />
              <span>Agent instructions <span className={optionalClass}>Optional</span></span>
            </label>
            <div className="mt-3 flex items-center gap-2">
              <select
                aria-label="Instruction template"
                value={templateId}
                disabled={insertion.isPending || loadingInitial || !templates.data}
                onChange={(event) => { setTemplateId(event.currentTarget.value); insertion.reset(); }}
                className="min-h-9 min-w-0 flex-1 rounded-lg border border-border bg-card px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
              >
                <option value="">{templates.isPending ? "Loading templates…" : "Choose a template"}</option>
                {templates.data?.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
              </select>
              <button type="button" className={subtleButton} disabled={!templateId || loadingInitial || insertion.isPending || instructionsTooLong} onClick={() => insertion.mutate(templateId)}>
                {insertion.isPending ? "Inserting…" : "Insert"}
              </button>
            </div>
            {loadingInitial && <p role="status" className="mt-2 text-sm text-muted-foreground">Loading template…</p>}
            {templates.isError && <p role="alert" className="mt-2 text-sm text-destructive">Could not load templates. <button type="button" className="underline" onClick={() => void templates.refetch()}>Try again</button></p>}
            {initialTemplate.isError && <p role="alert" className="mt-2 text-sm text-destructive">{initialTemplate.error.message} <button type="button" className="underline" onClick={() => void initialTemplate.refetch()}>Try again</button></p>}
            {insertion.isError && <p role="alert" className="mt-2 text-sm text-destructive">{insertion.error.message}</p>}
            <textarea
              id="project-instructions"
              ref={instructionsRef}
              value={instructions}
              readOnly={loadingInitial}
              onChange={(event) => setEditedInstructions(event.currentTarget.value)}
              className={`${fieldClass} mt-3 block min-h-40 flex-1 resize-y bg-card`}
              placeholder="Describe what the agent should do and how to report back."
              rows={7}
            />
            {instructionsTooLong && <p role="alert" className="mt-2 text-sm text-destructive">Shorten the project instructions to 10,000 characters or fewer before saving.</p>}
          </div>
          {creation.isError && <p role="alert" className="rounded-lg border border-destructive/25 bg-destructive/5 px-3 py-2.5 text-sm text-destructive md:col-span-2">{creation.error.message}</p>}
        </fieldset>
        <footer className="sticky bottom-0 flex justify-end gap-2.5 border-t border-border bg-card px-5 py-4 sm:px-7">
          <button type="button" className={subtleButton} disabled={creation.isPending} onClick={() => dialogRef.current?.close()}>Cancel</button>
          <button type="submit" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60" disabled={!canCreate}>
            <Plus size={17} aria-hidden="true" /> {creation.isPending ? "Creating…" : createRepository ? "Create project and repository" : "Create project"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
