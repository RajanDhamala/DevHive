import { queryOptions, useQuery } from "@tanstack/react-query";
import { apiRequest } from "../api";

export type TemplateSummary = { id: string; name: string; description: string };
export type Template = TemplateSummary & { markdown: string; revision: number };
type NewTemplate = { name: string; description: string; markdown: string };
export const templatesKey = ["instruction-templates"] as const;
export const templateListKey = (ownerId: string) => [...templatesKey, ownerId] as const;
export const maxTemplateBytes = 4 * 1024 * 1024;

export function useTemplates(ownerId: string) {
  return useQuery({
    queryKey: templateListKey(ownerId),
    queryFn: async ({ signal }) => {
      const { templates } = await apiRequest<{ templates: TemplateSummary[] }>("/api/templates", { signal });
      return templates;
    },
    staleTime: 60_000,
    retry: false,
  });
}

export function templateQuery(ownerId: string, id: string) {
  return queryOptions({
    queryKey: [...templatesKey, ownerId, id] as const,
    queryFn: async ({ signal }) => {
      const { template } = await apiRequest<{ template: Template }>(`/api/templates/${encodeURIComponent(id)}`, { signal });
      return template;
    },
    retry: false,
  });
}

export async function createTemplate(details: NewTemplate) {
  const { template } = await apiRequest<{ template: Template }>("/api/templates", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(details),
  });
  return template;
}

export async function saveTemplate(id: string, markdown: string, revision: number) {
  const { template } = await apiRequest<{ template: Template }>(`/api/templates/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: { "Content-Type": "text/markdown; charset=utf-8", "If-Match": `"${revision}"` },
    body: markdown,
  });
  return template;
}
