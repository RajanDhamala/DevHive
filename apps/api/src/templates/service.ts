import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
import { defaultTemplates } from "./defaults.js";

export const maxTemplateBytes = 4 * 1024 * 1024;

const markdownSource = z.string().refine((value) => Buffer.byteLength(value, "utf8") <= maxTemplateBytes, "Markdown is limited to 4 MiB.")
  .refine((value) => value.trim().length > 0, "Enter some Markdown instructions.")
  .refine((value) => !value.includes("\0"), "Markdown cannot contain null characters.");

export const newTemplate = z.strictObject({
  name: z.string().trim().min(1, "Enter a template name.").max(120, "Use 120 characters or fewer for the name.")
    .refine((value) => !/[\x00-\x1f\x7f]/.test(value), "Enter the name on one line."),
  description: z.string().trim().max(240, "Use 240 characters or fewer for the description.")
    .refine((value) => !/[\x00-\x1f\x7f]/.test(value), "Enter the description on one line.").optional(),
  markdown: markdownSource,
});

export const templateUpdate = z.strictObject({
  revision: z.number().int().min(0).max(2147483646, "Invalid template revision."),
  markdown: markdownSource,
});

const summaryFields = { key: true, name: true, description: true } as const;
const templateFields = { ...summaryFields, markdown: true, revision: true } as const;
const templateCatalog = defaultTemplates.map(({ id, name, description }) => ({ id, name, description }));

function templateSummary(row: { key: string; name: string | null; description: string | null }) {
  const defaults = templateCatalog.find(({ id }) => id === row.key);
  return { id: row.key, name: row.name ?? defaults?.name ?? row.key, description: row.description ?? defaults?.description ?? "" };
}

function templateDetails(row: { key: string; name: string | null; description: string | null; markdown: string; revision: number }) {
  return { ...templateSummary(row), markdown: row.markdown, revision: row.revision };
}

export async function listTemplates(db: PrismaClient, ownerId: string) {
  const custom = await db.instructionTemplate.findMany({
    where: { ownerId, name: { not: null } },
    select: summaryFields,
    orderBy: [{ name: "asc" }, { key: "asc" }],
  });
  return [...templateCatalog, ...custom.map(templateSummary)];
}

export async function getTemplate(db: PrismaClient, ownerId: string, key: string) {
  const defaults = defaultTemplates.find((template) => template.id === key);
  const saved = await db.instructionTemplate.findUnique({
    where: { ownerId_key: { ownerId, key } },
    select: templateFields,
  });
  if (saved) return templateDetails(saved);
  return defaults ? { ...defaults, revision: 0 } : null;
}

export async function createTemplate(db: PrismaClient, ownerId: string, input: z.output<typeof newTemplate>) {
  const saved = await db.instructionTemplate.create({
    data: { ...input, description: input.description || null, ownerId, key: randomUUID() },
    select: templateFields,
  });
  return templateDetails(saved);
}

export async function updateTemplate(db: PrismaClient, ownerId: string, key: string, input: z.output<typeof templateUpdate>) {
  const isPreset = templateCatalog.some(({ id }) => id === key);
  const { markdown, revision } = input;
  if (isPreset && revision === 0) {
    try {
      const saved = await db.instructionTemplate.create({ data: { ownerId, key, markdown }, select: templateFields });
      return { status: "saved", template: templateDetails(saved) } as const;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return { status: "conflict" } as const;
      }
      throw error;
    }
  }

  const [saved] = await db.instructionTemplate.updateManyAndReturn({
    where: { ownerId, key, revision },
    data: { markdown, revision: { increment: 1 } },
    select: templateFields,
  });
  if (saved) return { status: "saved", template: templateDetails(saved) } as const;
  if (!isPreset && !await db.instructionTemplate.findUnique({ where: { ownerId_key: { ownerId, key } }, select: { key: true } })) {
    return { status: "missing" } as const;
  }
  return { status: "conflict" } as const;
}
