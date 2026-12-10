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

export type NewProject = {
  name?: string;
  repositoryUrl: string;
  instructions: string;
};

export const projectsKey = ["projects"] as const;
export const projectListKey = (ownerId: string) => [...projectsKey, ownerId] as const;
const jsonHeaders = { "Content-Type": "application/json" };

export function useProjects(ownerId: string) {
  return useQuery({
    queryKey: projectListKey(ownerId),
    queryFn: ({ signal }) => apiRequest<{ projects: Project[] }>("/api/projects", { signal }),
    select: ({ projects }) => projects,
    staleTime: 30_000,
    retry: (attempt, error) => attempt < 1 && (!(error instanceof ApiError) || error.status >= 500),
  });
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
