import { z } from "zod";
import type { PrismaClient } from "../generated/prisma/client.js";
import { ProjectCheckoutStatus, ProjectStatus } from "../generated/prisma/enums.js";
import { githubCloneUrl, projectWorkspacePath } from "./repository.js";

const projectStatus = z.enum(ProjectStatus);
const projectBrief = z.string().trim().max(10000, "Use 10,000 characters or fewer for the project brief.")
  .refine((value) => !value.includes("\0"), "Project briefs cannot contain null characters.");

function isRepositoryUrl(value: string) {
  if (!/^https?:\/\//i.test(value) || /[\s\x00-\x1f\x7f]/.test(value)) return false;
  try {
    const url = new URL(value);
    return Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function repositoryName(repositoryUrl: string) {
  const url = new URL(repositoryUrl);
  const segment = url.pathname.split("/").filter(Boolean).at(-1) ?? "";
  let name = segment;
  try {
    name = decodeURIComponent(segment);
  } catch {
    // Keep the original segment when its percent encoding is invalid.
  }
  name = name.replace(/[\x00-\x1f\x7f]/g, "").replace(/\.git$/i, "").trim() || url.hostname;
  return Array.from(name).slice(0, 120).join("");
}

export const newProject = z.strictObject({
  name: z.string().trim().max(120, "Use 120 characters or fewer for the name.").optional(),
  repositoryUrl: z.string({ error: "Enter a repository URL." }).trim()
    .min(1, "Enter a repository URL.").max(2048, "Use 2,048 characters or fewer for the repository URL.")
    .refine((value) => !value || isRepositoryUrl(value), "Enter an HTTP or HTTPS repository URL without credentials."),
  instructions: projectBrief.optional().transform((value) => value || null),
  status: projectStatus.default(ProjectStatus.PENDING),
});

export const projectStatusUpdate = z.strictObject({ status: projectStatus });
export const projectBriefUpdate = z.strictObject({
  markdown: projectBrief.transform((value) => value || null),
  expectedMarkdown: z.string().max(10000).refine((value) => !value.includes("\0")).nullable(),
});
export const projectRoadmapUpdate = z.strictObject({
  markdown: z.string().max(16000, "Use 16,000 characters or fewer for the roadmap.")
    .refine((value) => value.trim().length > 0, "Enter a roadmap in Markdown.")
    .refine((value) => !value.includes("\0"), "Roadmaps cannot contain null characters."),
  revision: z.number().int().min(0).max(2147483646),
});

const projectFields = {
  id: true,
  name: true,
  repositoryUrl: true,
  destinationRepositoryUrl: true,
  instructions: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

const projectDetailFields = {
  ...projectFields,
  roadmapMarkdown: true,
  roadmapRevision: true,
  roadmapUpdatedAt: true,
  checkoutStatus: true,
  repositoryPrivate: true,
  previousCheckoutUrl: true,
} as const;

function withWorkspacePath(project: Awaited<ReturnType<typeof findProjectDetail>>) {
  if (!project) return null;
  const { previousCheckoutUrl, ...detail } = project;
  return {
    ...detail,
    canCheckout: Boolean(githubCloneUrl(project.repositoryUrl)) && (!project.repositoryPrivate || Boolean(previousCheckoutUrl)),
    workspacePath: project.checkoutStatus === ProjectCheckoutStatus.READY || previousCheckoutUrl ? projectWorkspacePath(project.id) : null,
  };
}

export function listProjects(db: PrismaClient, ownerId: string) {
  return db.project.findMany({
    where: { ownerId },
    select: projectFields,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
}

function findProjectDetail(db: PrismaClient, ownerId: string, id: string) {
  return db.project.findUnique({ where: { id, ownerId }, select: projectDetailFields });
}

export async function getProject(db: PrismaClient, ownerId: string, id: string) {
  return withWorkspacePath(await findProjectDetail(db, ownerId, id));
}

export function createProject(db: PrismaClient, ownerId: string, input: z.output<typeof newProject>, repository?: {
  private?: boolean;
  destinationUrl: string;
}) {
  return db.project.create({
    data: {
      ...input,
      ownerId,
      name: input.name || repositoryName(input.repositoryUrl),
      destinationRepositoryUrl: repository?.destinationUrl,
      repositoryPrivate: repository?.private,
      checkoutStatus: !repository?.private && githubCloneUrl(input.repositoryUrl) ? ProjectCheckoutStatus.QUEUED : null,
    },
    select: projectFields,
  });
}

export async function queueProjectCheckout(db: PrismaClient, ownerId: string, id: string) {
  const project = await getProject(db, ownerId, id);
  if (!project) return { status: "missing" } as const;
  if (!project.canCheckout) return { status: "unsupported" } as const;

  await db.project.updateMany({
    where: { id, ownerId, repositoryUrl: project.repositoryUrl, OR: [{ checkoutStatus: null }, { checkoutStatus: ProjectCheckoutStatus.FAILED }] },
    data: { checkoutStatus: ProjectCheckoutStatus.QUEUED, checkoutAt: null },
  });
  return { status: "accepted", project: await getProject(db, ownerId, id) } as const;
}

export async function updateProjectStatus(db: PrismaClient, ownerId: string, id: string, status: ProjectStatus) {
  const [project] = await db.project.updateManyAndReturn({
    where: { id, ownerId },
    data: { status },
    select: projectFields,
  });
  return project ?? null;
}

export async function updateProjectBrief(db: PrismaClient, ownerId: string, id: string, input: z.output<typeof projectBriefUpdate>) {
  const [project] = await db.project.updateManyAndReturn({
    where: { id, ownerId, instructions: input.expectedMarkdown },
    data: { instructions: input.markdown },
    select: projectDetailFields,
  });
  if (project) return { status: "saved", project: withWorkspacePath(project) } as const;

  const exists = await db.project.findUnique({ where: { id, ownerId }, select: { id: true } });
  return { status: exists ? "conflict" : "missing" } as const;
}

export async function updateProjectRoadmap(db: PrismaClient, ownerId: string, id: string, input: z.output<typeof projectRoadmapUpdate>) {
  const [project] = await db.project.updateManyAndReturn({
    where: { id, ownerId, roadmapRevision: input.revision },
    data: { roadmapMarkdown: input.markdown, roadmapRevision: { increment: 1 }, roadmapUpdatedAt: new Date() },
    select: projectDetailFields,
  });
  if (project) return { status: "saved", project: withWorkspacePath(project) } as const;

  const exists = await db.project.findUnique({ where: { id, ownerId }, select: { id: true } });
  return { status: exists ? "conflict" : "missing" } as const;
}
