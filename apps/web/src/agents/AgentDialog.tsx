import { useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Eye, EyeOff } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { navigation } from "../dashboard/navigation";
import { panelLink, subtleButton } from "../dashboard/styles";
import { cn } from "../lib/utils";
import { projectDetailKey, useProjects } from "../projects/api";
import { agentsKey, clients, createAgent, type Agent, type AgentAccess, type Client } from "./api";
import { ConnectionDialog, field, primaryButton } from "./controls";

function CopyButton({ text, label, onFailure }: { text: string; label: string; onFailure?: () => void }) {
  const [status, setStatus] = useState<"copied" | "blocked">();
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch {
      setStatus("blocked");
      onFailure?.();
    }
  }

  return (
    <button type="button" className={cn(subtleButton, "shrink-0")} onClick={() => void copy()}>
      {status === "copied" ? <Check aria-hidden="true" size={15} /> : <Copy aria-hidden="true" size={15} />}
      <span aria-live="polite">{status === "copied" ? "Copied" : status === "blocked" ? "Copy manually" : label}</span>
    </button>
  );
}

function AgentToken({ token }: { token: string }) {
  const [visible, setVisible] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="grid gap-2">
      <p role="status" className="text-sm font-semibold">Save this token now. You can only view it once.</p>
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="MCP token" type={visible ? "text" : "password"} ref={input} value={token} readOnly autoComplete="off" spellCheck={false}
          className={cn(field, "mt-0 flex-1 basis-40 font-mono")} onFocus={(event) => event.currentTarget.select()} />
        <button type="button" className={subtleButton} aria-label={visible ? "Hide token" : "Show token"} onClick={() => setVisible(!visible)}>
          {visible ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
        </button>
        <CopyButton label="Copy token" text={token} onFailure={() => { setVisible(true); input.current?.focus(); }} />
      </div>
    </div>
  );
}

function Setup({ agent, token, url }: { agent: Agent; token?: string; url: string }) {
  const setup = {
    codex: {
      label: "Run this command for Codex",
      snippet: `codex mcp add devhive --url ${url} --bearer-token-env-var DEVHIVE_MCP_TOKEN`,
    },
    "claude-code": {
      label: "Merge this entry into the project’s .mcp.json file",
      snippet: JSON.stringify({ mcpServers: { devhive: { type: "http", url, headers: { Authorization: "Bearer ${DEVHIVE_MCP_TOKEN}" } } } }, null, 2),
    },
    other: {
      label: "Configure Streamable HTTP with a bearer token from the environment",
      snippet: `URL: ${url}\nAuthorization: Bearer \${DEVHIVE_MCP_TOKEN}`,
    },
  }[agent.client];

  return (
    <div className="grid min-w-0 gap-4 leading-relaxed">
      <p className="wrap-anywhere"><strong>{agent.name}</strong> has planner access to <strong>{agent.projectName}</strong>.</p>
      {token ? <AgentToken token={token} /> : <p className="text-muted-foreground">If you lost the token, revoke this agent and create another one.</p>}
      <div className="grid min-w-0 gap-2">
        <p>Run this in Bash or Zsh, paste the token at the hidden prompt and press Enter. Launch the client from that shell.</p>
        <pre className="select-all rounded-lg border border-border bg-background p-3 font-mono text-xs leading-relaxed wrap-anywhere whitespace-pre-wrap">
          {"printf 'DevHive token> ' && read -rs DEVHIVE_MCP_TOKEN && export DEVHIVE_MCP_TOKEN && printf '\\n'"}
        </pre>
      </div>
      <div className="grid min-w-0 gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-medium">{setup.label}</h3>
          <CopyButton text={setup.snippet} label={agent.client === "codex" ? "Copy command" : "Copy config"} />
        </div>
        <pre className="select-all rounded-lg border border-border bg-background p-3 font-mono text-xs leading-relaxed wrap-anywhere whitespace-pre-wrap">{setup.snippet}</pre>
      </div>
      <p className="text-muted-foreground">Restart the client and ask it to call <code>get_project</code> to check access.</p>
    </div>
  );
}

export function AgentDialog({ ownerId, projectId, agent, url, onClose }: {
  ownerId: string;
  projectId?: string;
  agent?: Agent;
  url: string;
  onClose: () => void;
}) {
  const [issued, setIssued] = useState<AgentAccess>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [client, setClient] = useState<Client>("codex");
  const [name, setName] = useState("");
  const [project, setProject] = useState(projectId ?? "");
  const projects = useProjects(ownerId);
  const queryClient = useQueryClient();
  const formId = useId();
  const projectExists = projects.data?.some(({ id }) => id === project);
  const canCreate = !pending && !!name.trim() && projectExists;
  const selected = issued?.agent ?? agent;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCreate) return;
    setPending(true);
    setError("");
    try {
      // The one-time token belongs only to this dialog. List queries contain metadata.
      const result = await createAgent({ name: name.trim(), client, projectId: project });
      setIssued(result);
      void queryClient.invalidateQueries({ queryKey: agentsKey(ownerId) });
      void queryClient.invalidateQueries({ queryKey: projectDetailKey(ownerId, result.agent.projectId), exact: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the agent.");
    } finally {
      setPending(false);
    }
  }

  return (
    <ConnectionDialog title={selected ? `Set up ${clients[selected.client]}` : "New agent"} large busy={pending} onClose={onClose}
      actions={!selected && <button type="submit" form={formId} disabled={!canCreate} className={primaryButton}>
        {pending ? "Creating…" : "Create agent"}
      </button>}>
      {selected ? <Setup agent={selected} url={url} token={issued?.token} /> : (
        <form id={formId} onSubmit={submit}>
          <fieldset disabled={pending} className="grid min-w-0 gap-4">
            <label className="font-medium">
              Agent name
              <input value={name} onChange={(event) => setName(event.currentTarget.value)} data-initial-focus maxLength={80} required
                placeholder="e.g. Backend planner" autoComplete="off" className={field} />
            </label>
            <label className="font-medium">
              MCP client
              <select className={field} value={client} onChange={(event) => setClient(event.currentTarget.value as Client)}>
                {Object.entries(clients).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="min-w-0 font-medium">
              Project
              <select required value={projectExists ? project : ""} disabled={!projects.data?.length}
                onChange={(event) => setProject(event.currentTarget.value)} className={field}>
                <option value="">{projects.isPending ? "Loading projects…" : "Choose a project"}</option>
                {projects.data?.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
            {projects.isError && <p role="alert" className="text-destructive">{projects.error.message} <button type="button" className="underline" onClick={() => void projects.refetch()}>Try again</button></p>}
            {projects.data?.length === 0 && <p><Link className={panelLink} to={navigation.projects.path}>Create a project</Link> before registering a planner.</p>}
            <p className="leading-relaxed text-muted-foreground">The token lets this planner read the selected project and submit roadmap drafts for your review. It grants no GitHub access.</p>
            {error && <p role="alert" className="text-destructive">{error}</p>}
          </fieldset>
        </form>
      )}
    </ConnectionDialog>
  );
}
