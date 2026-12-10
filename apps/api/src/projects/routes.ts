import { Router } from "express";
import { z } from "zod";
import type { AuthConfig } from "../auth/config.js";
import { getCurrentOwner, ownerSessionCookie } from "../auth/session.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { createProject, listProjects, newProject, projectStatusUpdate, updateProjectStatus } from "./service.js";

export function createProjectsRouter(db: PrismaClient, config: AuthConfig) {
  const router = Router();
  const sessionCookie = ownerSessionCookie(config);

  router.use(async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    const owner = await getCurrentOwner(db, config, req.cookies[sessionCookie]);
    if (!owner) {
      res.status(401).json({ error: "Sign in required" });
      return;
    }
    if ((req.method === "POST" || req.method === "PATCH") && req.get("Origin") !== config.webOrigin) {
      res.status(403).json({ error: "Invalid request origin" });
      return;
    }
    res.locals.ownerId = owner.id;
    next();
  });

  router.get("/", async (_req, res) => {
    const projects = await listProjects(db, res.locals.ownerId);
    res.json({ projects });
  });

  router.post("/", async (req, res) => {
    const input = newProject.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: input.error.issues[0]?.message ?? "Invalid project details." });
      return;
    }

    const project = await createProject(db, res.locals.ownerId, input.data);
    res.status(201).json({ project });
  });

  router.patch("/:id/status", async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    const input = projectStatusUpdate.safeParse(req.body);
    if (!id.success || !input.success) {
      res.status(400).json({ error: "Invalid project or status." });
      return;
    }

    const project = await updateProjectStatus(db, res.locals.ownerId, id.data, input.data.status);
    if (!project) {
      res.status(404).json({ error: "Project not found." });
      return;
    }
    res.json({ project });
  });

  return router;
}
