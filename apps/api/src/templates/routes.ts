import { Router, json, text, type ErrorRequestHandler } from "express";
import type { AuthConfig } from "../auth/config.js";
import { getCurrentOwner, ownerSessionCookie } from "../auth/session.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { createTemplate, getTemplate, listTemplates, maxTemplateBytes, newTemplate, templateUpdate, updateTemplate } from "./service.js";

// A single UTF-8 byte in the Markdown can take up to six bytes in escaped JSON.
const createBodyLimit = 6 * (maxTemplateBytes + 120 * 4 + 240 * 4) + 256;

export function createTemplatesRouter(db: PrismaClient, config: AuthConfig) {
  const router = Router();
  const sessionCookie = ownerSessionCookie(config);

  router.use(async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    const owner = await getCurrentOwner(db, config, req.cookies[sessionCookie]);
    if (!owner) {
      res.status(401).json({ error: "Sign in required" });
      return;
    }
    if ((req.method === "POST" || req.method === "PUT") && req.get("Origin") !== config.webOrigin) {
      res.status(403).json({ error: "Invalid request origin" });
      return;
    }
    res.locals.ownerId = owner.id;
    next();
  });

  router.get("/", async (_req, res) => {
    res.json({ templates: await listTemplates(db, res.locals.ownerId) });
  });

  router.post("/", json({ limit: createBodyLimit, inflate: false }), async (req, res) => {
    if (req.is("application/json") === false) {
      res.status(415).json({ error: "Send template details as JSON." });
      return;
    }
    const input = newTemplate.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: input.error.issues[0]?.message ?? "Invalid template." });
      return;
    }
    const template = await createTemplate(db, res.locals.ownerId, input.data);
    res.status(201).location(`/api/templates/${template.id}`).set("ETag", `"${template.revision}"`).json({ template });
  });

  router.get("/:key", async (req, res) => {
    const template = await getTemplate(db, res.locals.ownerId, req.params.key);
    if (!template) {
      res.status(404).json({ error: "Template not found." });
      return;
    }
    res.set("ETag", `"${template.revision}"`).json({ template });
  });

  router.put("/:key", text({ type: "text/markdown", limit: maxTemplateBytes, inflate: false }), async (req, res) => {
    if (req.is("text/markdown") === false) {
      res.status(415).json({ error: "Send the template as text/markdown." });
      return;
    }
    const revisionHeader = req.get("If-Match");
    if (!revisionHeader) {
      res.status(428).json({ error: "Load the current template before saving changes." });
      return;
    }
    const revision = /^"(\d{1,10})"$/.exec(revisionHeader)?.[1];
    const input = templateUpdate.safeParse({ revision: Number(revision), markdown: req.body });
    if (!input.success) {
      res.status(400).json({ error: input.error.issues[0]?.message ?? "Invalid template." });
      return;
    }

    const result = await updateTemplate(db, res.locals.ownerId, req.params.key, input.data);
    if (result.status === "missing") {
      res.status(404).json({ error: "Template not found." });
      return;
    }
    if (result.status === "conflict") {
      res.status(412).json({ error: "This template changed since you opened it. Load the latest version before saving." });
      return;
    }
    res.set("ETag", `"${result.template.revision}"`).json({ template: result.template });
  });

  const handleParseError: ErrorRequestHandler = (error, _req, res, next) => {
    if (error?.type === "entity.too.large") {
      res.status(413).json({ error: "Markdown is limited to 4 MiB." });
    } else if (error?.type === "entity.parse.failed") {
      res.status(400).json({ error: "Invalid template JSON." });
    } else if (error?.type === "encoding.unsupported" || error?.type === "charset.unsupported") {
      res.status(415).json({ error: "Send an uncompressed UTF-8 request." });
    } else {
      next(error);
    }
  };
  router.use(handleParseError);
  return router;
}
