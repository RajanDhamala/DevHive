import { useQuery } from "@tanstack/react-query";
import { ApiError, apiRequest } from "../api";

export const taskStatuses = {
  PENDING: { label: "Pending", color: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" },
  IN_PROGRESS: { label: "In progress", color: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200" },
  BLOCKED: { label: "Blocked", color: "bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200" },
  COMPLETED: { label: "Completed", color: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" },
  FAILED: { label: "Failed", color: "bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200" },
} as const;

export const taskPriorities = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
} as const;

export type TaskStatus = keyof typeof taskStatuses;
export type TaskPriority = keyof typeof taskPriorities;

export type Task = {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  plan: { roadmapRevision: number } | null;
  step: number | null;
  milestone: string | null;
  acceptance: string | null;
  proposedCommit: string | null;
  prerequisites: { id: string; title: string; step: number; status: TaskStatus }[];
  createdAt: string;
  updatedAt: string;
};

type NewTask = {
  projectId: string;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: TaskPriority;
};

export const tasksKey = ["tasks"] as const;
export const taskListKey = (ownerId: string) => [...tasksKey, ownerId] as const;
const jsonHeaders = { "Content-Type": "application/json" };

export function useTasks(ownerId: string) {
  return useQuery({
    queryKey: taskListKey(ownerId),
    queryFn: ({ signal }) => apiRequest<{ tasks: Task[] }>("/api/tasks", { signal }),
    select: ({ tasks }) => tasks,
    staleTime: 30_000,
    retry: (attempt, error) => attempt < 1 && (!(error instanceof ApiError) || error.status >= 500),
  });
}

export function createTask(task: NewTask) {
  return apiRequest<{ task: Task }>("/api/tasks", {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify(task),
  });
}

export function changeTaskStatus(id: string, status: TaskStatus) {
  return apiRequest<{ task: Task }>(`/api/tasks/${encodeURIComponent(id)}/status`, {
    method: "PATCH",
    headers: jsonHeaders,
    body: JSON.stringify({ status }),
  });
}
