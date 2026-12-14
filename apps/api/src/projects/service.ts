import { z } from "zod";
import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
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
export const roadmapReview = z.strictObject({
  draftId: z.uuid(),
  decision: z.enum(["accept", "discard"]),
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
  roadmapDraft: { select: { id: true, markdown: true, revision: true, createdAt: true, agentName: true } },
  roadmapGeneration: { select: { client: true, startedAt: true, error: true, execution: true } },
  executionPlans: { orderBy: { roadmapRevision: "desc" }, take: 1 },
  _count: { select: { planners: true } },
  checkoutStatus: true,
  repositoryPrivate: true,
  previousCheckoutUrl: true,
} as const;

export function generationExpired(startedAt: Date) {
  return Date.now() - startedAt.getTime() >= 300_000;
}

function withWorkspacePath(project: Awaited<ReturnType<typeof findProjectDetail>>) {
  if (!project) return null;
  const { previousCheckoutUrl, _count, roadmapGeneration, executionPlans, ...detail } = project;
  return {
    ...detail,
    executionPlan: executionPlans[0] ?? null,
    roadmapGeneration: roadmapGeneration && !roadmapGeneration.error && generationExpired(roadmapGeneration.startedAt)
      ? { ...roadmapGeneration, error: "Generation was interrupted. Try again." }
      : roadmapGeneration,
    hasPlanner: _count.planners > 0,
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

async function updateDocument(db: PrismaClient, ownerId: string, id: string,
  expected: { instructions: string | null } | { roadmapRevision: number }, data: Prisma.ProjectUpdateInput) {
  try {
    const project = await db.project.update({ where: { id, ownerId, ...expected }, data, select: projectDetailFields });
    return { status: "saved", project: withWorkspacePath(project) } as const;
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025")) throw error;
    const exists = await db.project.findUnique({ where: { id, ownerId }, select: { id: true } });
    return { status: exists ? "conflict" : "missing" } as const;
  }
}

export function updateProjectBrief(db: PrismaClient, ownerId: string, id: string, input: z.output<typeof projectBriefUpdate>) {
  return updateDocument(db, ownerId, id, { instructions: input.expectedMarkdown }, { instructions: input.markdown });
}

function roadmapChange(markdown: string) {
  return { roadmapMarkdown: markdown, roadmapRevision: { increment: 1 }, roadmapUpdatedAt: new Date() };
}

export function updateProjectRoadmap(db: PrismaClient, ownerId: string, id: string, input: z.output<typeof projectRoadmapUpdate>) {
  return updateDocument(db, ownerId, id, { roadmapRevision: input.revision }, roadmapChange(input.markdown));
}

// Both planner paths hold the project row lock and verify their grant before submitting.
export async function insertRoadmapDraft(tx: Prisma.TransactionClient, projectId: string, agentName: string,
  currentRevision: number, input: z.output<typeof projectRoadmapUpdate>) {
  const { revision, markdown } = projectRoadmapUpdate.parse(input);
  if (currentRevision !== revision) return { status: "conflict" } as const;
  const { count } = await tx.roadmapDraft.createMany({
    data: { projectId, agentName, markdown, revision },
    skipDuplicates: true,
  });
  return { status: count ? "submitted" : "pending" } as const;
}

export function reviewRoadmapDraft(db: PrismaClient, ownerId: string, id: string, input: z.output<typeof roadmapReview>) {
  return db.$transaction(async (tx) => {
    const [project] = await tx.$queryRaw<{ roadmapRevision: number }[]>`
      SELECT "roadmapRevision" FROM "Project" WHERE id = ${id}::uuid AND "ownerId" = ${ownerId}::uuid FOR UPDATE
    `;
    if (!project) return "missing";
    const draft = await tx.roadmapDraft.findUnique({ where: { id: input.draftId, projectId: id } });
    if (!draft) return "resolved";
    if (input.decision === "accept") {
      if (draft.revision !== project.roadmapRevision) return "conflict";
      await tx.project.update({ where: { id, ownerId }, data: roadmapChange(draft.markdown) });
    }
    await tx.roadmapDraft.delete({ where: { id: draft.id } });
    return "reviewed";
  });
}
