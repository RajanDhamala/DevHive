import { z } from "zod";

export const githubRepositoryName = z.string().trim().min(1, "Enter a repository name.")
  .max(100).regex(/^[a-z0-9_.-]+$/i, "Use letters, numbers, periods, hyphens, or underscores.")
  .refine((name) => name !== "." && name !== ".." && !name.toLowerCase().endsWith(".git"), "Choose a repository name that does not end in .git.");

const githubLogin = z.string().regex(/^[a-z0-9-]{1,39}$/i);
const id = z.number().int().positive().refine(Number.isSafeInteger);
const remoteRepository = z.object({
  id,
  name: githubRepositoryName,
  owner: z.object({ id, login: githubLogin }),
  private: z.boolean(),
  updated_at: z.string(),
  pushed_at: z.string().nullable(),
});

export const expectedRepository = z.strictObject({
  id,
  fullName: z.string().min(3).max(140),
  revision: z.string().min(1).max(100),
});

export class RepositoryError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

const changed = () => new RepositoryError(409, "The GitHub repository changed. Close and reopen repository settings before trying again.");

export function createGitHubRepositories(token?: string, send = fetch) {
  async function request(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: object) {
    let response: Response;
    try {
      response = await send(`https://api.github.com${path}`, {
        method,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "DevHive",
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        redirect: "manual",
        signal: AbortSignal.timeout(8_000),
      });
    } catch {
      throw new RepositoryError(502, "GitHub did not respond. Check GitHub for the result before retrying.");
    }
    if (response.status >= 300 && response.status < 400) throw changed();
    if (response.status === 401 || response.status === 403) {
      throw new RepositoryError(403, "Check that the server's GitHub repository credential has access and permission for this action.");
    }
    if (response.status === 404) throw new RepositoryError(404, "GitHub could not find the repository or the credential cannot access it.");
    if (response.status === 409 || response.status === 422) {
      throw new RepositoryError(409, "GitHub rejected this repository change. The name may already be in use.");
    }
    if (!response.ok) throw new RepositoryError(502, "GitHub could not complete the request.");
    return response;
  }

  function path(fullName: string) {
    return `/repos/${fullName.split("/").map(encodeURIComponent).join("/")}`;
  }

  async function read(response: Response, ownerId: string) {
    const data = await response.json().catch(() => null);
    const result = remoteRepository.safeParse(data);
    if (!result.success) throw new RepositoryError(502, "GitHub returned an unexpected repository response.");
    const repository = result.data;
    if (String(repository.owner.id) !== ownerId) {
      throw new RepositoryError(403, "Only repositories owned by the DevHive owner's GitHub account can be managed here.");
    }
    const fullName = `${repository.owner.login}/${repository.name}`;
    return {
      id: repository.id,
      name: repository.name,
      fullName,
      url: `https://github.com/${fullName}`,
      private: repository.private,
      revision: `${repository.updated_at}/${repository.pushed_at ?? ""}`,
    };
  }

  return {
    async create(ownerId: string, input: { name: string; description?: string; private: boolean }) {
      const user = z.object({ id }).safeParse(await (await request("GET", "/user")).json().catch(() => null));
      if (!user.success || String(user.data.id) !== ownerId) {
        throw new RepositoryError(403, "The repository credential must belong to the DevHive owner's GitHub account.");
      }
      return read(await request("POST", "/user/repos", input), ownerId);
    },
    async get(ownerId: string, fullName: string) {
      const repository = await read(await request("GET", path(fullName)), ownerId);
      if (repository.fullName.toLowerCase() !== fullName.toLowerCase()) throw changed();
      return repository;
    },
    async rename(ownerId: string, fullName: string, name: string) {
      return read(await request("PATCH", path(fullName), { name }), ownerId);
    },
    async delete(fullName: string) {
      await request("DELETE", path(fullName));
    },
  };
}

export type GitHubRepositories = ReturnType<typeof createGitHubRepositories>;
