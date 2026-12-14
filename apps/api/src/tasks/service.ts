import { z } from "zod";
import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
import { TaskPriority, TaskStatus } from "../generated/prisma/enums.js";

export const newTask = z.strictObject({
  projectId: z.uuid("Select a project."),
  title: z.string().trim().min(1, "Enter a task title.").max(120, "Use 120 characters or fewer for the title."),
  description: z.string().trim().max(10000, "Use 10,000 characters or fewer for the description.")
    .optional().transform((value) => value || null),
  status: z.enum(TaskStatus).default(TaskStatus.PENDING),
  priority: z.enum(TaskPriority).default(TaskPriority.MEDIUM),
});

export const taskStatusUpdate = z.strictObject({ status: z.enum(TaskStatus) });

const taskFields = {
  id: true,
  projectId: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  plan: { select: { roadmapRevision: true } },
  step: true,
  milestone: true,
  acceptance: true,
  proposedCommit: true,
  prerequisites: { select: { id: true, title: true, step: true, status: true }, orderBy: { step: "asc" } },
  createdAt: true,
  updatedAt: true,
} as const;

export function listTasks(db: PrismaClient, ownerId: string) {
  return db.task.findMany({
    where: { project: { ownerId } },
    select: taskFields,
    orderBy: [{ createdAt: "desc" }, { step: "asc" }, { id: "desc" }],
  });
}

export async function createTask(db: PrismaClient, ownerId: string, input: z.output<typeof newTask>) {
  const { projectId, ...fields } = input;

  try {
    return await db.task.create({
      data: { ...fields, project: { connect: { id: projectId, ownerId } } },
      select: taskFields,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      return null;
    }
    throw error;
  }
}

export async function updateTaskStatus(db: PrismaClient, ownerId: string, id: string, status: TaskStatus) {
  return db.$transaction(async (tx) => {
    // Serialize starting a dependent with reopening its prerequisite.
    const [project] = await tx.$queryRaw<{ id: string }[]>`
      SELECT p.id FROM "Project" p JOIN "Task" t ON p.id = t."projectId"
      WHERE t.id = ${id}::uuid AND p."ownerId" = ${ownerId}::uuid FOR UPDATE OF p
    `;
    if (!project) return null;
    const where = { id, projectId: project.id };
    if ((status === "IN_PROGRESS" || status === "COMPLETED") &&
      await tx.task.count({ where: { ...where, prerequisites: { some: { status: { not: "COMPLETED" } } } } })) {
      return { error: "Complete the prerequisite tasks first." };
    }
    if (status !== "COMPLETED" &&
      await tx.task.count({ where: { ...where, dependents: { some: { status: { in: ["IN_PROGRESS", "COMPLETED"] } } } } })) {
      return { error: "Move dependent tasks back to pending or blocked before reopening this task." };
    }
    return tx.task.update({ where, data: { status }, select: taskFields });
  });
}
