import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "../api";

export const clients = { codex: "Codex", "claude-code": "Claude Code", other: "Other MCP client" } as const;
export type Client = keyof typeof clients;
export type NewAgent = { name: string; client: Client; projectId: string };
export type Agent = NewAgent & {
  id: string;
  projectName: string;
  createdAt: string;
  lastUsedAt: string | null;
};
export type AgentAccess = { agent: Agent; token: string };

export const providerNames = { deepseek: "DeepSeek", openrouter: "OpenRouter" } as const;
export type Provider = keyof typeof providerNames;
export type Connection = { provider: Provider; verifiedAt: string };

export const agentsKey = (ownerId: string) => ["agents", ownerId] as const;
export const providersKey = (ownerId: string) => ["providers", ownerId] as const;
const jsonHeaders = { "Content-Type": "application/json" };

export function useAgents(ownerId: string) {
  return useQuery({
    queryKey: agentsKey(ownerId),
    queryFn: ({ signal }) => apiRequest<{ agents: Agent[]; mcpUrl: string }>("/api/agents", { signal }),
    refetchInterval: 30_000,
    gcTime: 0,
    retry: false,
  });
}

export function useProviders(ownerId: string) {
  return useQuery({
    queryKey: providersKey(ownerId),
    queryFn: async ({ signal }) => (await apiRequest<{ providers: Connection[] }>("/api/providers", { signal })).providers,
    gcTime: 0,
    retry: false,
  });
}

export function createAgent(input: NewAgent) {
  return apiRequest<AgentAccess>("/api/agents", {
    method: "POST", headers: jsonHeaders, body: JSON.stringify(input), cache: "no-store",
  });
}

export function revokeAgent(id: string) {
  return apiRequest<void>(`/api/agents/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function connectProvider(provider: Provider, apiKey: string) {
  return apiRequest<Connection>(`/api/providers/${provider}`, {
    method: "PUT", headers: jsonHeaders, body: JSON.stringify({ apiKey }), cache: "no-store",
  });
}

export function testProvider(provider: Provider) {
  return apiRequest<Connection>(`/api/providers/${provider}/test`, { method: "POST" });
}

export function disconnectProvider(provider: Provider) {
  return apiRequest<void>(`/api/providers/${provider}`, { method: "DELETE" });
}
