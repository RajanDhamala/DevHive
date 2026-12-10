import { z } from "zod";
import type { PrismaClient } from "../generated/prisma/client.js";
import { ProjectStatus } from "../generated/prisma/enums.js";

const projectStatus = z.enum(ProjectStatus);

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
  instructions: z.string().trim().max(10000, "Use 10,000 characters or fewer for instructions.")
    .optional().transform((value) => value || null),
  status: projectStatus.default(ProjectStatus.PENDING),
});

export const projectStatusUpdate = z.strictObject({ status: projectStatus });

const projectFields = {
  id: true,
  name: true,
  repositoryUrl: true,
  instructions: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

export function listProjects(db: PrismaClient, ownerId: string) {
  return db.project.findMany({
    where: { ownerId },
    select: projectFields,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
}

export function createProject(db: PrismaClient, ownerId: string, input: z.output<typeof newProject>) {
  return db.project.create({
    data: { ...input, ownerId, name: input.name || repositoryName(input.repositoryUrl) },
    select: projectFields,
  });
}

export async function updateProjectStatus(db: PrismaClient, ownerId: string, id: string, status: ProjectStatus) {
  const [project] = await db.project.updateManyAndReturn({
    where: { id, ownerId },
    data: { status },
    select: projectFields,
  });
  return project ?? null;
}
