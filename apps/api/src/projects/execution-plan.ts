import { z } from "zod";
import type { PrismaClient } from "../generated/prisma/client.js";
import { TaskPriority } from "../generated/prisma/enums.js";

const text = (limit: number) => z.string().trim().min(1).max(limit).refine((value) => !value.includes("\0"));
const line = (limit: number) => text(limit).refine((value) => !/[\r\n]/.test(value));
const step = z.strictObject({
  milestone: line(120),
  title: line(120),
  description: text(1000),
  priority: z.enum(TaskPriority),
  acceptance: text(600),
  proposedCommit: line(160),
  dependsOn: z.array(z.number().int().positive()).max(23),
});

// Dependencies point backwards in the proposed order, so cycles and self-references are impossible.
export const planSteps = z.array(step).min(1).max(24).superRefine((steps, ctx) => {
  for (const [i, { dependsOn }] of steps.entries()) {
    if (dependsOn.some((n) => n > i) || new Set(dependsOn).size !== dependsOn.length) {
      ctx.addIssue({ code: "custom", path: [i, "dependsOn"], message: "Choose each earlier task at most once." });
    }
  }
  if (Buffer.byteLength(JSON.stringify(steps)) > 90_000) {
    ctx.addIssue({ code: "custom", message: "Shorten the plan before saving." });
  }
});

export function parseGeneratedPlan(output: string) {
  const json = output.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");
  try {
    return planSteps.safeParse(JSON.parse(json)).data;
  } catch {
    return undefined;
  }
}

const expected = { planId: z.uuid(), version: z.number().int().positive() };
export const planReview = z.discriminatedUnion("decision", [
  z.strictObject({ ...expected, decision: z.literal("discard") }),
  z.strictObject({ ...expected, decision: z.enum(["save", "approve"]), steps: planSteps }),
]);

export async function reviewPlan(db: PrismaClient, ownerId: string, projectId: string, input: z.infer<typeof planReview>) {
  return db.$transaction(async (tx) => {
    const [project] = await tx.$queryRaw<{ roadmapRevision: number }[]>`
      SELECT "roadmapRevision" FROM "Project" WHERE id = ${projectId}::uuid AND "ownerId" = ${ownerId}::uuid FOR UPDATE
    `;
    if (!project) return "missing";
    const plan = await tx.executionPlan.findUnique({
      where: { id: input.planId, projectId, version: input.version, approvedAt: null },
      select: { id: true, roadmapRevision: true },
    });
    if (!plan) return "conflict";
    if (input.decision === "discard") {
      await tx.executionPlan.delete({ where: { id: plan.id } });
      return "discarded";
    }
    if (plan.roadmapRevision !== project.roadmapRevision) return "stale";

    const approvedAt = input.decision === "approve" ? new Date() : null;
    await tx.executionPlan.update({
      where: { id: plan.id },
      data: { steps: input.steps, version: { increment: 1 }, approvedAt },
    });
    if (!approvedAt) return "saved";

    const ids: string[] = [];
    for (const [i, { dependsOn, ...fields }] of input.steps.entries()) {
      const task = await tx.task.create({
        data: {
          ...fields, projectId, planId: plan.id, step: i + 1, createdAt: approvedAt,
          prerequisites: { connect: dependsOn.map((n) => ({ id: ids[n - 1] })) },
        },
        select: { id: true },
      });
      ids.push(task.id);
    }
    return "approved";
  });
}
