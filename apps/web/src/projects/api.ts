import { useQuery } from "@tanstack/react-query";
import { ApiError, apiRequest } from "../api";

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
  instructions: string | null;
  status: ProjectStatus;
  createdAt: string;
  updatedAt: string;
};

export type ProjectDetail = Project & {
  roadmapMarkdown: string | null;
  roadmapRevision: number;
  roadmapUpdatedAt: string | null;
  checkoutStatus: "QUEUED" | "CLONING" | "READY" | "FAILED" | null;
  canCheckout: boolean;
  workspacePath: string | null;
};

export type NewProject = { name?: string; repositoryUrl: string; instructions: string };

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
      const status = query.state.data?.checkoutStatus;
      return status === "QUEUED" || status === "CLONING" ? 2_000 : false;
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

export function createProject(project: NewProject) {
  return apiRequest<{ project: Project }>("/api/projects", {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify(project),
  });
}

export function changeProjectStatus(id: string, status: ProjectStatus) {
  return apiRequest<{ project: Project }>(`/api/projects/${encodeURIComponent(id)}/status`, {
    method: "PATCH",
    headers: jsonHeaders,
    body: JSON.stringify({ status }),
  });
}
