import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { PrismaClient } from "../generated/prisma/client.js";
import { projectWorkspacePath } from "../projects/repository.js";
import { insertRoadmapDraft, type projectRoadmapUpdate } from "../projects/service.js";

export const newAgent = z.strictObject({
  name: z.string().trim().min(1).max(80).regex(/^[^\x00-\x1f\x7f]+$/),
  client: z.enum(["codex", "claude-code", "other"]),
  projectId: z.uuid(),
});

const agentFields = {
  id: true, name: true, client: true, projectId: true, createdAt: true, lastUsedAt: true,
  project: { select: { name: true } },
} as const;

function summary<T extends { project: { name: string } }>({ project, ...agent }: T) {
  return { ...agent, projectName: project.name };
}

const digest = (token: string) => createHash("sha256").update(token).digest("hex");

export async function listAgents(db: PrismaClient, ownerId: string) {
  const agents = await db.plannerAgent.findMany({
    where: { project: { ownerId } }, select: agentFields, orderBy: { createdAt: "desc" },
  });
  return agents.map(summary);
}

export async function createAgent(db: PrismaClient, ownerId: string, input: z.infer<typeof newAgent>) {
  const { projectId, name, client } = newAgent.parse(input);
  const project = await db.project.findUnique({ where: { id: projectId, ownerId }, select: { id: true } });
  if (!project) return null;
  const token = `dhp_${randomBytes(32).toString("base64url")}`;
  const agent = await db.plannerAgent.create({
    data: { name, client, tokenHash: digest(token), project: { connect: { id: projectId, ownerId } } },
    select: agentFields,
  });
  return { agent: summary(agent), token };
}

export async function revokeAgent(db: PrismaClient, ownerId: string, id: string) {
  const result = await db.plannerAgent.deleteMany({ where: { id, project: { ownerId } } });
  return result.count === 1;
}

// A planner credential grants one role on one project. No tool accepts a project selector.
export type Planner = { id: string; projectId: string; ownerGithubId: string };

export async function authenticatePlanner(db: PrismaClient, ownerGithubId: string, token: string): Promise<Planner | null> {
  if (!/^dhp_[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [planner] = await db.plannerAgent.updateManyAndReturn({
    where: { tokenHash: digest(token), project: { owner: { githubId: ownerGithubId } } },
    data: { lastUsedAt: new Date() },
    select: { id: true, projectId: true },
  });
  return planner ? { ...planner, ownerGithubId } : null;
}

export async function getPlannerProject(db: PrismaClient, planner: Planner) {
  const project = await db.project.findUnique({
    where: { id: planner.projectId, owner: { githubId: planner.ownerGithubId }, planners: { some: { id: planner.id } } },
    select: {
      id: true, name: true, repositoryUrl: true, destinationRepositoryUrl: true, instructions: true,
      status: true, roadmapRevision: true, roadmapMarkdown: true, checkoutStatus: true,
      roadmapDraft: { select: { id: true } },
    },
  });
  if (!project) return null;
  const { roadmapDraft, ...detail } = project;
  return {
    ...detail, hasPendingDraft: Boolean(roadmapDraft),
    workspacePath: project.checkoutStatus === "READY" ? projectWorkspacePath(project.id) : null,
  };
}

export function submitRoadmap(db: PrismaClient, planner: Planner, input: z.infer<typeof projectRoadmapUpdate>) {
  return db.$transaction(async (tx) => {
    // Lock both the grant and project so revocation, edits and competing submissions serialize.
    const [current] = await tx.$queryRaw<{ name: string; roadmapRevision: number }[]>`
      SELECT agent."name", project."roadmapRevision"
      FROM "PlannerAgent" agent
      JOIN "Project" project ON project.id = agent."projectId"
      JOIN "User" owner ON owner.id = project."ownerId"
      WHERE agent.id = ${planner.id}::uuid AND project.id = ${planner.projectId}::uuid
        AND owner."githubId" = ${planner.ownerGithubId}
      FOR UPDATE OF project, agent
    `;
    if (!current) return { status: "revoked" } as const;
    return insertRoadmapDraft(tx, planner.projectId, current.name, current.roadmapRevision, input);
  });
}
