import { z } from "zod";
import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
import { createGitHubRepositories, expectedRepository, githubRepositoryName, RepositoryError, type GitHubRepositories } from "../github/repositories.js";
import { checkoutClaimTimeoutMs } from "./checkouts.js";
import { githubCloneUrl } from "./repository.js";
import { createProject, getProject, newProject } from "./service.js";

const newRepository = z.strictObject({
  name: githubRepositoryName,
  description: z.string().trim().max(350).optional(),
  private: z.boolean().default(true),
});

export const projectWithNewRepository = newProject.omit({ repositoryUrl: true, status: true }).extend({
  name: z.string().trim().min(1, "Enter a project title.").max(120),
  referenceRepositoryUrl: newProject.shape.repositoryUrl.optional(),
  repository: newRepository,
});
export const destinationRepositoryInput = z.union([
  z.strictObject({ repositoryUrl: newProject.shape.repositoryUrl }),
  z.strictObject({ repository: newRepository }),
]);
export const repositoryRename = z.strictObject({ expected: expectedRepository, name: githubRepositoryName });
export const repositoryDeletion = z.strictObject({ expected: expectedRepository, confirmation: z.string().max(140) });

type Owner = { id: string; githubId: string; githubLogin: string };
type RepositoryChange = { name: string } | { confirmation: string };

function requireRepositories(github: GitHubRepositories | undefined) {
  if (!github) throw new RepositoryError(503, "Set GITHUB_REPOSITORY_TOKEN on the DevHive server to manage GitHub repositories.");
  return github;
}

function repositoryPath(url: string | null) {
  const cloneUrl = githubCloneUrl(url);
  return cloneUrl ? new URL(cloneUrl).pathname.slice(1, -4) : null;
}

function isOwnerRepository(fullName: string, owner: Owner) {
  return fullName.split("/")[0].toLowerCase() === owner.githubLogin.toLowerCase();
}

function requireOwnerRepository(url: string | null, owner: Owner) {
  const fullName = repositoryPath(url);
  if (!fullName) throw new RepositoryError(400, "Choose a destination GitHub repository first.");
  if (!isOwnerRepository(fullName, owner)) {
    throw new RepositoryError(403, "This repository belongs to another GitHub account.");
  }
  return fullName;
}

export function withRepositoryManagement(project: Awaited<ReturnType<typeof getProject>>, github?: GitHubRepositories) {
  if (!project) return null;
  const repositoryManagement = project.destinationRepositoryUrl
    ? (github ? "available" : "setup-required")
    : (github ? "destination-required" : "destination-setup-required");
  return { ...project, repositoryManagement };
}

export async function createProjectAndRepository(
  db: PrismaClient, owner: Owner, github: GitHubRepositories | undefined, input: z.output<typeof projectWithNewRepository>,
) {
  const { repository, name, instructions, referenceRepositoryUrl } = input;
  const remote = await requireRepositories(github).create(owner.githubId, repository);
  try {
    return await createProject(db, owner.id, {
      name, instructions, repositoryUrl: referenceRepositoryUrl ?? remote.url, status: "PENDING",
    }, {
      destinationUrl: remote.url,
      private: referenceRepositoryUrl ? undefined : remote.private,
    });
  } catch {
    throw new RepositoryError(503, `GitHub created ${remote.url}. Link that URL to finish creating the project.`);
  }
}

export async function setProjectDestination(
  db: PrismaClient, owner: Owner, projectId: string, github: GitHubRepositories | undefined,
  input: z.output<typeof destinationRepositoryInput>,
) {
  let createdUrl: string | undefined;
  try {
    await db.$transaction(async (tx) => {
      const [project] = await tx.$queryRaw<{ destinationRepositoryUrl: string | null }[]>`
        SELECT "destinationRepositoryUrl" FROM "Project"
        WHERE "id" = ${projectId}::uuid AND "ownerId" = ${owner.id}::uuid
        FOR UPDATE
      `;
      if (!project) throw new RepositoryError(404, "Project not found.");
      if (project.destinationRepositoryUrl) throw new RepositoryError(409, "This project already has a destination repository.");

      const remote = "repositoryUrl" in input
        ? await (github ?? createGitHubRepositories()).get(owner.githubId, requireOwnerRepository(input.repositoryUrl, owner))
        : await requireRepositories(github).create(owner.githubId, input.repository);
      if ("repository" in input) createdUrl = remote.url;
      await tx.project.update({ where: { id: projectId }, data: { destinationRepositoryUrl: remote.url } });
    }, { timeout: 20_000 });
  } catch (error) {
    if (!createdUrl) throw error;
    throw new RepositoryError(503, `GitHub created ${createdUrl}. Link that URL to set the project destination.`);
  }
  return getProject(db, owner.id, projectId);
}

export async function readProjectRepository(db: PrismaClient, owner: Owner, projectId: string, github: GitHubRepositories | undefined) {
  const project = await getProject(db, owner.id, projectId);
  if (!project) throw new RepositoryError(404, "Project not found.");
  const fullName = requireOwnerRepository(project.destinationRepositoryUrl, owner);
  return requireRepositories(github).get(owner.githubId, fullName);
}

export async function changeProjectRepository(
  db: PrismaClient,
  owner: Owner,
  projectId: string,
  github: GitHubRepositories | undefined,
  expected: z.output<typeof expectedRepository>,
  change: RepositoryChange,
) {
  if ("confirmation" in change && change.confirmation !== expected.fullName) {
    throw new RepositoryError(400, "Enter the exact owner/repository name to confirm deletion.");
  }
  const project = await getProject(db, owner.id, projectId);
  if (!project) throw new RepositoryError(404, "Project not found.");
  const fullName = requireOwnerRepository(project.destinationRepositoryUrl, owner);
  if (fullName.toLowerCase() !== expected.fullName.toLowerCase()) {
    throw new RepositoryError(409, "The project's repository link changed. Reopen repository settings.");
  }
  const client = requireRepositories(github);
  const normalizedName = fullName.toLowerCase();
  const matches = (url: string | null) => repositoryPath(url)?.toLowerCase() === normalizedName;
  const links = ["https", "http"].flatMap((protocol) => [
    `${protocol}://github.com/${normalizedName}`, `${protocol}://github.com/${normalizedName}.git`,
  ]);

  // Lock linked projects so checkout claims and DevHive repository changes cannot race.
  let changedOnGitHub = false;
  try {
    await db.$transaction(async (tx) => {
      const linked = await tx.$queryRaw<{
        id: string;
        repositoryUrl: string | null;
        destinationRepositoryUrl: string | null;
        checkoutStatus: string | null;
        checkoutAt: Date | null;
        previousCheckoutUrl: string | null;
      }[]>`
        SELECT "id", "repositoryUrl", "destinationRepositoryUrl", "checkoutStatus", "checkoutAt", "previousCheckoutUrl"
        FROM "Project"
        WHERE "ownerId" = ${owner.id}::uuid AND (
          lower(rtrim("repositoryUrl", '/')) IN (${Prisma.join(links)})
          OR lower(rtrim("destinationRepositoryUrl", '/')) IN (${Prisma.join(links)})
        )
        ORDER BY "id" FOR UPDATE
      `;
      if (!linked.some((entry) => entry.id === projectId && matches(entry.destinationRepositoryUrl))) {
        throw new RepositoryError(409, "The project's destination repository changed.");
      }
      if (linked.some(({ repositoryUrl, checkoutStatus, checkoutAt }) =>
        matches(repositoryUrl) && checkoutStatus === "CLONING" && checkoutAt && checkoutAt.getTime() > Date.now() - checkoutClaimTimeoutMs,
      )) {
        throw new RepositoryError(409, "Wait for the active checkout to finish and try again.");
      }
      const remote = await client.get(owner.githubId, fullName);
      if (remote.id !== expected.id || remote.fullName !== expected.fullName || remote.revision !== expected.revision) {
        throw new RepositoryError(409, "The GitHub repository changed. Close and reopen repository settings before trying again.");
      }

      if ("name" in change) {
        if (change.name === remote.name) return;
        const renamed = await client.rename(owner.githubId, remote.fullName, change.name);
        changedOnGitHub = true;
        if (renamed.id !== expected.id) throw new RepositoryError(409, "GitHub returned a different repository after the rename.");
        for (const entry of linked) {
          const previousCheckoutUrl = entry.previousCheckoutUrl ??
            (entry.checkoutStatus === "READY" ? githubCloneUrl(entry.repositoryUrl) : null);
          await tx.project.update({
            where: { id: entry.id },
            data: {
              destinationRepositoryUrl: matches(entry.destinationRepositoryUrl) ? renamed.url : undefined,
              ...(matches(entry.repositoryUrl) ? {
                repositoryUrl: renamed.url,
                repositoryPrivate: renamed.private,
                previousCheckoutUrl,
                checkoutStatus: previousCheckoutUrl || !renamed.private ? "QUEUED" : null,
                checkoutAt: null,
              } : {}),
            },
          });
        }
      } else {
        await client.delete(remote.fullName);
        changedOnGitHub = true;
        for (const entry of linked) {
          await tx.project.update({
            where: { id: entry.id },
            data: {
              destinationRepositoryUrl: matches(entry.destinationRepositoryUrl) ? null : undefined,
              ...(matches(entry.repositoryUrl) ? {
                repositoryUrl: null,
                repositoryPrivate: null,
                checkoutStatus: entry.checkoutStatus === "READY" || entry.previousCheckoutUrl ? "READY" : null,
                previousCheckoutUrl: null,
                checkoutAt: null,
              } : {}),
            },
          });
        }
      }
    }, { timeout: 20_000 });
  } catch (error) {
    if (!changedOnGitHub) throw error;
    throw new RepositoryError(503, "GitHub completed the change, but DevHive could not save it. Check the repository on GitHub.");
  }
  return getProject(db, owner.id, projectId);
}
