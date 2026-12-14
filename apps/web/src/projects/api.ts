import { useQuery } from "@tanstack/react-query";
import { ApiError, apiRequest } from "../api";
import type { TaskPriority } from "../tasks/api";

export const projectStatuses = {
  PENDING: { label: "Pending", color: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" },
  IN_PROGRESS: { label: "In progress", color: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200" },
  PAUSED: { label: "Paused", color: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200" },
  COMPLETED: { label: "Completed", color: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" },
  FAILED: { label: "Failed", color: "bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200" },
} as const;

export type ProjectStatus = keyof typeof projectStatuses;

export type Project = {
  id: string;
  name: string;
  repositoryUrl: string | null;
  destinationRepositoryUrl: string | null;
  instructions: string | null;
  status: ProjectStatus;
  createdAt: string;
  updatedAt: string;
};

export type LocalPlanner = "codex" | "claude-code";

export type PlanStep = {
  milestone: string;
  title: string;
  description: string;
  priority: TaskPriority;
  acceptance: string;
  proposedCommit: string;
  dependsOn: number[];
};

export type ExecutionPlan = {
  id: string;
  version: number;
  roadmapRevision: number;
  steps: PlanStep[];
  approvedAt: string | null;
  client: LocalPlanner;
};

export type ProjectDetail = Project & {
  hasPlanner: boolean;
  roadmapGeneration: { client: LocalPlanner; startedAt: string; error: string | null; execution: boolean } | null;
  executionPlan: ExecutionPlan | null;
  roadmapDraft: { id: string; markdown: string; revision: number; createdAt: string; agentName: string } | null;
  roadmapMarkdown: string | null;
  roadmapRevision: number;
  roadmapUpdatedAt: string | null;
  checkoutStatus: "QUEUED" | "CLONING" | "READY" | "FAILED" | null;
  repositoryPrivate: boolean | null;
  repositoryManagement: "available" | "setup-required" | "destination-required" | "destination-setup-required";
  canCheckout: boolean;
  workspacePath: string | null;
};

type NewGitHubRepository = { name: string; description?: string; private: boolean };

export type NewProject = { instructions: string } & (
  { name?: string; repositoryUrl: string } |
  { name: string; referenceRepositoryUrl?: string; repository: NewGitHubRepository }
);

export type NewProjectDestination = { repositoryUrl: string } | { repository: NewGitHubRepository };

export type ProjectRepository = {
  id: number;
  name: string;
  fullName: string;
  url: string;
  private: boolean;
  revision: string;
};

export const projectsKey = ["projects"] as const;
export const projectListKey = (ownerId: string) => [...projectsKey, ownerId] as const;
export const projectDetailKey = (ownerId: string, id: string) => [...projectListKey(ownerId), id] as const;
const jsonHeaders = { "Content-Type": "application/json" };
export const isTransientProjectError = (error: Error) => !(error instanceof ApiError) || error.status >= 500;
const retryProjectRead = (attempt: number, error: Error) => attempt < 1 && isTransientProjectError(error);

export function useProjects(ownerId: string) {
  return useQuery({
    queryKey: projectListKey(ownerId),
    queryFn: ({ signal }) => apiRequest<{ projects: Project[] }>("/api/projects", { signal }),
    select: ({ projects }) => projects,
    staleTime: 30_000,
    retry: retryProjectRead,
  });
}

export function useProject(ownerId: string, id: string) {
  return useQuery({
    queryKey: projectDetailKey(ownerId, id),
    queryFn: async ({ signal }) => {
      const { project } = await apiRequest<{ project: ProjectDetail }>(`/api/projects/${encodeURIComponent(id)}`, { signal });
      return project;
    },
    staleTime: 30_000,
    refetchInterval: (query) => {
      const generation = query.state.data?.roadmapGeneration;
      if (generation && !generation.error) return 2_000;
      const status = query.state.data?.checkoutStatus;
      if (status === "QUEUED" || status === "CLONING") return 2_000;
      return query.state.data?.hasPlanner ? 10_000 : false;
    },
    retry: retryProjectRead,
  });
}

export function queueProjectCheckout(id: string) {
  return apiRequest<{ project: ProjectDetail }>(`/api/projects/${encodeURIComponent(id)}/checkout`, { method: "POST" });
}

export async function saveProjectBrief(id: string, markdown: string, expectedMarkdown: string | null) {
  const { project } = await apiRequest<{ project: ProjectDetail }>(`/api/projects/${encodeURIComponent(id)}/brief`, {
    method: "PATCH",
    headers: jsonHeaders,
    body: JSON.stringify({ markdown, expectedMarkdown }),
  });
  return project;
}

export async function saveProjectRoadmap(id: string, markdown: string, revision: number) {
  const { project } = await apiRequest<{ project: ProjectDetail }>(`/api/projects/${encodeURIComponent(id)}/roadmap`, {
    method: "PATCH",
    headers: jsonHeaders,
    body: JSON.stringify({ markdown, revision }),
  });
  return project;
}

export function reviewRoadmapDraft(id: string, draftId: string, decision: "accept" | "discard") {
  return apiRequest<void>(`/api/projects/${encodeURIComponent(id)}/roadmap-draft`, {
    method: "POST", headers: jsonHeaders, body: JSON.stringify({ draftId, decision }),
  });
}

export function generateRoadmap(id: string, client: LocalPlanner, revision: number) {
  return apiRequest<{ accepted: true }>(`/api/projects/${encodeURIComponent(id)}/roadmap-generation`, {
    method: "POST", headers: jsonHeaders, body: JSON.stringify({ client, revision }),
  });
}

export function generateExecutionPlan(id: string, client: LocalPlanner, revision: number) {
  return apiRequest<{ accepted: true }>(`/api/projects/${encodeURIComponent(id)}/execution-plan-generation`, {
    method: "POST", headers: jsonHeaders, body: JSON.stringify({ client, revision }),
  });
}

export function reviewExecutionPlan(id: string, plan: ExecutionPlan, decision: "discard" | "save" | "approve", steps: PlanStep[]) {
  return apiRequest<void>(`/api/projects/${encodeURIComponent(id)}/execution-plan`, {
    method: "POST", headers: jsonHeaders,
    body: JSON.stringify({ planId: plan.id, version: plan.version, decision, steps: decision === "discard" ? undefined : steps }),
  });
}

export function createProject(project: NewProject) {
  return apiRequest<{ project: Project }>("repository" in project ? "/api/projects/with-repository" : "/api/projects", {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify(project),
  });
}

export async function loadProjectRepository(id: string, signal: AbortSignal) {
  const { repository } = await apiRequest<{ repository: ProjectRepository }>(`/api/projects/${encodeURIComponent(id)}/repository`, { signal });
  return repository;
}

export async function setProjectDestination(id: string, destination: NewProjectDestination) {
  const { project } = await apiRequest<{ project: ProjectDetail }>(`/api/projects/${encodeURIComponent(id)}/destination-repository`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify(destination),
  });
  return project;
}

export function updateProjectRepository(id: string, repository: ProjectRepository, change: { name: string } | { confirmation: string }) {
  const { id: repositoryId, fullName, revision } = repository;
  return apiRequest<{ project: ProjectDetail }>(`/api/projects/${encodeURIComponent(id)}/repository`, {
    method: "name" in change ? "PATCH" : "DELETE",
    headers: jsonHeaders,
    body: JSON.stringify({ expected: { id: repositoryId, fullName, revision }, ...change }),
  });
}

export function changeProjectStatus(id: string, status: ProjectStatus) {
  return apiRequest<{ project: Project }>(`/api/projects/${encodeURIComponent(id)}/status`, {
    method: "PATCH",
    headers: jsonHeaders,
    body: JSON.stringify({ status }),
  });
}
