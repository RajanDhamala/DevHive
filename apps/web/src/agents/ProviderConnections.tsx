import { useMutation, useQueryClient } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";
import { emptyIcon, panel, panelIcon, panelTitle, subtleButton } from "../dashboard/styles";
import { cn } from "../lib/utils";
import { connectProvider, disconnectProvider, providerNames, providersKey, testProvider, useProviders, type Connection, type Provider } from "./api";
import { ConnectionDialog, dateFormat, field, primaryButton, RemoveAccess } from "./controls";
import { DeepSeekPricing } from "./DeepSeekPricing";
import deepseekLogo from "./deepseek.svg";
import openRouterLogo from "./openrouter.svg";

function KeyDialog({ provider, replacing, onClose, onSaved }: {
  provider: Provider;
  replacing: boolean;
  onClose: () => void;
  onSaved: (connection: Connection) => void;
}) {
  const key = useRef<HTMLInputElement>(null);
  const formId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const name = providerNames[provider];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !key.current) return;
    // Keep credentials in the password field and the request, outside the query cache.
    const apiKey = key.current.value.trim();
    if (!/^[!-~]{1,512}$/.test(apiKey)) {
      setError("Enter a valid API key without spaces.");
      return;
    }
    setPending(true);
    setError("");
    try {
      const connection = await connectProvider(provider, apiKey);
      onSaved(connection);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not verify the key.");
    } finally {
      setPending(false);
    }
  }

  return (
    <ConnectionDialog title={replacing ? `Replace ${name} key` : `Connect ${name}`} busy={pending} onClose={onClose}
      actions={<button type="submit" form={formId} disabled={pending} className={primaryButton}>
        {pending ? "Verifying…" : replacing ? "Verify and replace" : "Verify and save"}
      </button>}>
      <form onSubmit={submit} id={formId} className="grid gap-3">
        <label className="font-medium">
          {name} API key
          <input ref={key} type="password" data-initial-focus required autoComplete="off" spellCheck={false} maxLength={512}
            placeholder="Paste your API key" className={field} disabled={pending} />
        </label>
        <p className="leading-relaxed text-muted-foreground">
          DevHive checks the key with {name} and stores it encrypted on the server. Verification sends no prompts.
          {replacing && " Your existing key stays in use until verification succeeds."}
        </p>
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </form>
    </ConnectionDialog>
  );
}

function ProviderRow({ provider, connection, ownerId }: { provider: Provider; connection?: Connection; ownerId: string }) {
  const [editing, setEditing] = useState(false);
  const queryClient = useQueryClient();
  const queryKey = providersKey(ownerId);
  const name = providerNames[provider];
  const isDeepSeek = provider === "deepseek";

  function update(saved?: Connection) {
    void queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData<Connection[]>(queryKey, (current) => {
      const others = (current ?? []).filter((item) => item.provider !== provider);
      return saved ? [...others, saved] : others;
    });
  }

  const test = useMutation({ mutationFn: () => testProvider(provider), onSuccess: update });

  return (
    <li className="flex min-w-0 flex-wrap items-center justify-between gap-3 p-4 sm:px-5">
      <div className="flex items-center gap-3">
        <span className={cn(emptyIcon, isDeepSeek ? "bg-blue-50 dark:bg-blue-100" : "bg-violet-50 dark:bg-violet-100")}>
          <img src={isDeepSeek ? deepseekLogo : openRouterLogo} alt="" className="w-7" />
        </span>
        <div>
          <h3 className="font-semibold">{name}</h3>
          <p className="mt-0.5 flex items-center gap-1.5 text-[13px] text-muted-foreground" role="status">
            <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", test.isError ? "bg-destructive" : connection ? "bg-emerald-500" : "bg-muted-foreground")} />
            {connection ? (
              <span>{test.isError ? "Last verified" : "Verified"} <time dateTime={connection.verifiedAt}>{dateFormat.format(new Date(connection.verifiedAt))}</time></span>
            ) : "No key saved"}
          </p>
        </div>
      </div>
      {isDeepSeek && <DeepSeekPricing />}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={name}>
        {connection && (
          <button type="button" className={subtleButton} onClick={() => test.mutate()} disabled={test.isPending}>
            {test.isPending ? "Testing…" : "Test connection"}
          </button>
        )}
        <button type="button" className={subtleButton} disabled={test.isPending} aria-haspopup="dialog"
          onClick={() => { test.reset(); setEditing(true); }}>
          {connection ? "Replace key" : `Connect ${name}`}
        </button>
        {connection && (
          <RemoveAccess label="Disconnect" disabled={test.isPending}
            description={`This removes the saved ${name} key from DevHive. The key stays active at ${name}.`}
            onRemove={async () => { await disconnectProvider(provider); test.reset(); update(); }} />
        )}
      </div>
      {test.isError && <p role="alert" className="basis-full text-sm text-destructive">{test.error.message}</p>}
      {test.isSuccess && <p role="status" className="basis-full text-sm text-muted-foreground">{name} accepted the saved key.</p>}
      {editing && <KeyDialog provider={provider} replacing={!!connection} onClose={() => setEditing(false)} onSaved={update} />}
    </li>
  );
}

export function ProviderConnections({ ownerId }: { ownerId: string }) {
  const providers = useProviders(ownerId);
  return (
    <section aria-labelledby="providers-title" className={panel}>
      <header className="border-b border-border px-4 py-4 sm:px-5">
        <h2 id="providers-title" className={cn(panelTitle, "flex gap-2.5")}><KeyRound size={18} className={panelIcon} aria-hidden="true" /> Model providers</h2>
        <p className="mt-1 text-sm text-muted-foreground">Save and verify optional API keys. Codex and Claude Code use their own sign-ins.</p>
      </header>
      {providers.isPending && <p role="status" className="p-5 text-sm text-muted-foreground">Loading connections…</p>}
      {providers.isError && (
        <p role="alert" className="p-5 text-sm text-destructive">{providers.error.message} <button className="underline" type="button" onClick={() => void providers.refetch()}>Try again</button></p>
      )}
      {providers.data && (
        <ul className="divide-y divide-border">
          {(["deepseek", "openrouter"] as const).map((provider) => (
            <ProviderRow key={provider} provider={provider} ownerId={ownerId} connection={providers.data.find((item) => item.provider === provider)} />
          ))}
        </ul>
      )}
    </section>
  );
}
