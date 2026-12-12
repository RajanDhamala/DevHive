import { useQueryClient } from "@tanstack/react-query";
import { Bot, Folder, Plus, SquareTerminal } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { AgentDialog } from "../agents/AgentDialog";
import { ProviderConnections } from "../agents/ProviderConnections";
import { agentsKey, clients, revokeAgent, useAgents, type Agent } from "../agents/api";
import { dateFormat, primaryButton, RemoveAccess } from "../agents/controls";
import { useDashboard } from "../dashboard/DashboardLayout";
import { projectPath } from "../dashboard/navigation";
import { emptyIcon, pageTitle, panel, panelIcon, panelTitle, subtleButton } from "../dashboard/styles";
import { cn } from "../lib/utils";
import { projectDetailKey } from "../projects/api";

export function AgentsPage() {
  const { owner } = useDashboard();
  const agents = useAgents(owner.id);
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const projectId = params.get("projectId") || undefined;
  const [dialog, setDialog] = useState<"new" | Agent>();
  const url = agents.data?.mcpUrl ?? "http://127.0.0.1:3000/mcp";

  function closeDialog() {
    setDialog(undefined);
    if (projectId) {
      const next = new URLSearchParams(params);
      next.delete("projectId");
      setParams(next, { replace: true });
    }
  }

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className={pageTitle}>Agents</h1>
          <p className="mt-1 text-sm text-muted-foreground">Manage project access for your planners and connect model providers.</p>
        </div>
        <button type="button" className={primaryButton} onClick={() => setDialog("new")} aria-haspopup="dialog">
          <Plus size={18} aria-hidden="true" /> New agent
        </button>
      </header>

      <section aria-labelledby="planners-title" className={panel}>
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
          <div>
            <h2 id="planners-title" className={cn(panelTitle, "flex gap-2.5")}><Bot size={18} className={panelIcon} aria-hidden="true" /> MCP planners</h2>
            <p className="mt-1 text-sm text-muted-foreground">Each planner can read one project and submit draft roadmaps.</p>
          </div>
          <code className="select-all rounded-md bg-background px-2.5 py-1.5 text-xs wrap-anywhere" title="MCP endpoint">{url}</code>
        </header>
        {agents.isPending && <p role="status" className="p-5 text-sm text-muted-foreground">Loading agents…</p>}
        {agents.isError && (
          <p role="alert" className="p-5 text-sm text-destructive">{agents.error.message} <button className="underline" type="button" onClick={() => void agents.refetch()}>Try again</button></p>
        )}
        {agents.data?.agents.length === 0 && (
          <div className="flex min-h-48 flex-col items-center justify-center gap-2 px-5 py-8 text-center">
            <span className={emptyIcon}><SquareTerminal size={20} aria-hidden="true" /></span>
            <p className="font-semibold">No agents yet</p>
            <p className="max-w-md text-sm leading-relaxed text-muted-foreground">Create an agent to get a project token and setup instructions for Codex, Claude Code, or another MCP client.</p>
          </div>
        )}
        {!!agents.data?.agents.length && (
          <ul className="divide-y divide-border">
            {agents.data.agents.map((agent) => (
              <li key={agent.id} className="grid items-center gap-3 p-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_auto_auto] lg:gap-8">
                <div className="flex min-w-0 items-start gap-3">
                  <span className={emptyIcon}><SquareTerminal size={19} aria-hidden="true" /></span>
                  <div className="min-w-0">
                    <h3 className="font-semibold wrap-anywhere">{agent.name}</h3>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
                      <span>{clients[agent.client]}</span>
                      <Link className="flex min-w-0 items-center gap-1.5 wrap-anywhere hover:text-foreground hover:underline" to={projectPath(agent.projectId)}>
                        <Folder size={14} className="shrink-0" aria-hidden="true" /> {agent.projectName}
                      </Link>
                    </div>
                  </div>
                </div>
                <p className="text-[13px] text-muted-foreground">
                  {agent.lastUsedAt ? <>Last used <time dateTime={agent.lastUsedAt}>{dateFormat.format(new Date(agent.lastUsedAt))}</time></> : "Never used"}
                </p>
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label={agent.name}>
                  <button type="button" className={subtleButton} onClick={() => setDialog(agent)} aria-haspopup="dialog">Setup</button>
                  <RemoveAccess label="Revoke" description={<>Revoking <strong>{agent.name}</strong> immediately removes its token’s access to <strong>{agent.projectName}</strong>.</>}
                    onRemove={async () => {
                      await revokeAgent(agent.id);
                      void queryClient.invalidateQueries({ queryKey: projectDetailKey(owner.id, agent.projectId), exact: true });
                      await queryClient.invalidateQueries({ queryKey: agentsKey(owner.id) });
                    }} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ProviderConnections ownerId={owner.id} />
      {(dialog || projectId) && (
        <AgentDialog ownerId={owner.id} projectId={projectId} agent={dialog === "new" ? undefined : dialog} url={url} onClose={closeDialog} />
      )}
    </>
  );
}
