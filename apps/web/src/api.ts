import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient();
export const sessionKey = ["owner-session"] as const;
export const contributionKey = ["github", "contributions"] as const;
const sessionPath = "/api/auth/me";

export type Owner = {
  id: string;
  githubId: string;
  githubLogin: string;
};

export type ContributionRange = "year" | "quarter";

export type ContributionDay = {
  date: string;
  weekday: number;
  contributionCount: number;
  contributionLevel: "NONE" | "FIRST_QUARTILE" | "SECOND_QUARTILE" | "THIRD_QUARTILE" | "FOURTH_QUARTILE";
};

export type ContributionCalendar = {
  totalContributions: number;
  weeks: { contributionDays: ContributionDay[] }[];
};

export type Contributions =
  | { status: "reauth-required" }
  | {
      status: "ready";
      calendar: ContributionCalendar;
      today: { date: string; timeZone: string; commitCount: number; hasCommits: boolean; contributionCount: number };
    };

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function clearSession() {
  // A pending session refresh must not restore the owner after sign-out or expiry.
  await queryClient.cancelQueries({ queryKey: sessionKey });
  queryClient.setQueryData(sessionKey, null);
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, options);
  if (!response.ok) {
    if (response.status === 401 && path !== sessionPath) await clearSession();
    const body = await response.json().catch(() => null);
    const fallback = [502, 503, 504].includes(response.status)
      ? "The DevHive API is unavailable. Check that it’s running, then try again."
      : "DevHive could not complete the request.";
    throw new ApiError(response.status, typeof body?.error === "string" ? body.error : fallback);
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

export async function getOwner(signal: AbortSignal) {
  try {
    const { user } = await apiRequest<{ user: Owner }>(sessionPath, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    });
    return user;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export async function signOut() {
  await apiRequest<void>("/api/auth/logout", { method: "POST" });
  await clearSession();
}

export function getContributions(range: ContributionRange, timeZone: string, signal: AbortSignal) {
  const params = new URLSearchParams({ range, timeZone });
  return apiRequest<Contributions>(`/api/github/contributions?${params}`, { signal });
}
