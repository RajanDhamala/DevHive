import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Prisma, PrismaClient } from "../generated/prisma/client.js";
import { requestPlan } from "../runner/client.js";
import { plannerClient, runnerSocketPath, type PlannerRequest } from "../runner/protocol.js";
import { parseGeneratedPlan } from "./execution-plan.js";
import { githubCloneUrl } from "./repository.js";
import { generationExpired, insertRoadmapDraft, projectRoadmapUpdate } from "./service.js";

export const generationInput = z.strictObject({ client: plannerClient, revision: projectRoadmapUpdate.shape.revision });

type Run = {
  id: string;
  ownerId: string;
  revision: number;
  updatedAt: Date;
  plan: PlannerRequest;
};

async function lockProject(tx: Prisma.TransactionClient, ownerId: string, id: string) {
  const [row] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Project" WHERE id = ${id}::uuid AND "ownerId" = ${ownerId}::uuid FOR UPDATE
  `;
  if (!row) return null;
  return tx.project.findUnique({
    where: { id, ownerId },
    select: {
      id: true, name: true, updatedAt: true, repositoryUrl: true, destinationRepositoryUrl: true,
      checkoutStatus: true, instructions: true, roadmapMarkdown: true, roadmapRevision: true,
      roadmapGeneration: true, roadmapDraft: { select: { id: true } },
      executionPlans: { orderBy: { roadmapRevision: "desc" }, take: 1, select: { approvedAt: true, roadmapRevision: true } },
    },
  });
}

function fail(db: PrismaClient, run: Run, error: string) {
  return db.roadmapGeneration.updateMany({ where: { id: run.id, projectId: run.plan.id }, data: { error } });
}

async function generate(db: PrismaClient, run: Run) {
  const plan = run.plan;
  const name = plan.client === "codex" ? "Codex" : "Claude Code";
  const result = await requestPlan(runnerSocketPath(), plan);
  if ("failure" in result) {
    const errors = {
      busy: "Another project is using the local planner. Try again when it finishes.",
      unavailable: "Planner unavailable. Restart make api or your separate runner helper.",
      missing: `Install ${name} on the DevHive host and restart the helper.`,
      login: plan.client === "codex" ? "Sign in with ChatGPT using codex login on the DevHive host."
        : "Sign in to Claude Code using claude auth login on the DevHive host.",
      snapshot: "Could not read the matching checkout. Check the runner workspace or use the manual planner prompt.",
      timeout: `${name} timed out. Try again.`,
      failed: `${name} could not finish the draft. Check CLI access and usage limits, then try again.`,
    };
    return fail(db, run, errors[result.failure]);
  }
  const steps = "execution" in result ? parseGeneratedPlan(result.execution) : undefined;
  const draft = "markdown" in result ? projectRoadmapUpdate.safeParse({ markdown: result.markdown, revision: run.revision }).data : undefined;
  if ("kind" in plan ? !steps : !draft) {
    return fail(db, run, "kind" in plan ? "The planner returned an invalid task list. Generate a new plan."
      : "The planner returned empty or invalid Markdown, or exceeded 16,000 characters.");
  }

  await db.$transaction(async (tx) => {
    const project = await lockProject(tx, run.ownerId, plan.id);
    const active = project?.roadmapGeneration;
    if (!project || active?.id !== run.id || generationExpired(active.startedAt)) return;
    if (project.updatedAt.getTime() !== run.updatedAt.getTime() || project.roadmapRevision !== run.revision ||
      (!("kind" in plan) && (project.checkoutStatus !== "READY" || githubCloneUrl(project.repositoryUrl) !== plan.repositoryUrl))) {
      await tx.roadmapGeneration.update({ where: { id: run.id }, data: { error: "The project changed. Generate a fresh draft." } });
      return;
    }
    if (steps) {
      await tx.executionPlan.create({ data: { projectId: plan.id, client: plan.client, roadmapRevision: run.revision, steps } });
    } else if (draft) {
      await insertRoadmapDraft(tx, plan.id, name, project.roadmapRevision, draft);
    }
    await tx.roadmapGeneration.delete({ where: { id: run.id } });
  });
}

export async function startGeneration(db: PrismaClient, ownerId: string, projectId: string, input: z.infer<typeof generationInput>,
  kind: "roadmap" | "execution" = "roadmap") {
  // Commit the reservation before contacting the local helper. Never hold a database lock during inference.
  const reservation = await db.$transaction(async (tx) => {
    const project = await lockProject(tx, ownerId, projectId);
    if (!project) return { status: 404, error: "Project not found." } as const;
    if (project.roadmapRevision !== input.revision) return { status: 409, error: "The roadmap changed. Check the latest version." } as const;
    if (project.roadmapDraft) return { status: 409, error: "Review the pending draft first." } as const;
    const current = project.roadmapGeneration;
    if (current && !current.error && !generationExpired(current.startedAt)) {
      return { status: 409, error: "This project already has a planner running." } as const;
    }
    const base = { id: project.id, name: project.name, client: input.client, brief: project.instructions };
    let plan: PlannerRequest;
    if (kind === "execution") {
      if (!project.roadmapMarkdown) return { status: 409, error: "Save a roadmap first." } as const;
      const previous = project.executionPlans[0];
      if (previous && (!previous.approvedAt || previous.roadmapRevision === input.revision)) {
        return { status: 409, error: previous.approvedAt ? "This roadmap already has tasks." : "Review the existing plan first." } as const;
      }
      plan = { ...base, kind, roadmap: project.roadmapMarkdown };
    } else {
      const repositoryUrl = githubCloneUrl(project.repositoryUrl);
      if (!repositoryUrl || project.checkoutStatus !== "READY") {
        return { status: 409, error: "A ready GitHub checkout is required for local generation." } as const;
      }
      plan = { ...base, repositoryUrl, roadmap: project.roadmapMarkdown,
        reference: repositoryUrl !== githubCloneUrl(project.destinationRepositoryUrl) };
    }
    if (current) await tx.roadmapGeneration.delete({ where: { id: current.id } });
    const id = randomUUID();
    await tx.roadmapGeneration.create({ data: { id, projectId, client: input.client, execution: kind === "execution" } });
    return { status: 202, run: { id, ownerId, revision: input.revision, updatedAt: project.updatedAt, plan } } as const;
  });
  if (reservation.status !== 202) return reservation;
  const { run } = reservation;
  void generate(db, run).catch(async () => {
    await fail(db, run, "Could not save the generated draft. Try again.").catch(() => {
      console.error("Could not update planner status.");
    });
  });
  return { status: 202 } as const;
}
