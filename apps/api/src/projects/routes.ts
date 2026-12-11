import { Router } from "express";
import { z } from "zod";
import type { AuthConfig } from "../auth/config.js";
import { getCurrentOwner, ownerSessionCookie } from "../auth/session.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { githubCloneUrl } from "./repository.js";
import {
  createProject, getProject, listProjects, newProject, projectBriefUpdate, projectRoadmapUpdate, projectStatusUpdate, queueProjectCheckout, updateProjectBrief, updateProjectRoadmap, updateProjectStatus,
} from "./service.js";

export function createProjectsRouter(db: PrismaClient, config: AuthConfig, wakeProjectCheckouts: () => void) {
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

  router.get("/:id", async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: "Invalid project." });
      return;
    }
    const project = await getProject(db, res.locals.ownerId, id.data);
    if (!project) {
      res.status(404).json({ error: "Project not found." });
      return;
    }
    res.json({ project });
  });

  router.post("/", async (req, res) => {
    const input = newProject.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: input.error.issues[0]?.message ?? "Invalid project details." });
      return;
    }

    const project = await createProject(db, res.locals.ownerId, input.data);
    if (githubCloneUrl(project.repositoryUrl)) wakeProjectCheckouts();
    res.status(201).json({ project });
  });

  router.post("/:id/checkout", async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: "Invalid project." });
      return;
    }
    const result = await queueProjectCheckout(db, res.locals.ownerId, id.data);
    if (result.status === "missing" || (result.status === "accepted" && !result.project)) {
      res.status(404).json({ error: "Project not found." });
      return;
    }
    if (result.status === "unsupported") {
      res.status(400).json({ error: "Automatic checkout requires a GitHub repository URL." });
      return;
    }
    if (result.project?.checkoutStatus === "QUEUED") wakeProjectCheckouts();
    res.status(202).json({ project: result.project });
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

  router.patch("/:id/brief", async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    const input = projectBriefUpdate.safeParse(req.body);
    if (!id.success || !input.success) {
      res.status(400).json({ error: input.error?.issues[0]?.message ?? "Invalid project or brief." });
      return;
    }

    const result = await updateProjectBrief(db, res.locals.ownerId, id.data, input.data);
    if (result.status === "missing") {
      res.status(404).json({ error: "Project not found." });
      return;
    }
    if (result.status !== "saved") {
      res.status(409).json({ error: "The brief changed. Copy your draft, then reopen the editor to review the latest version." });
      return;
    }
    res.json({ project: result.project });
  });

  router.patch("/:id/roadmap", async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    const input = projectRoadmapUpdate.safeParse(req.body);
    if (!id.success || !input.success) {
      res.status(400).json({ error: input.error?.issues[0]?.message ?? "Invalid project or roadmap." });
      return;
    }

    const result = await updateProjectRoadmap(db, res.locals.ownerId, id.data, input.data);
    if (result.status === "missing") {
      res.status(404).json({ error: "Project not found." });
      return;
    }
    if (result.status !== "saved") {
      res.status(409).json({ error: "The roadmap changed. Copy your draft, then reopen the editor to review the latest version." });
      return;
    }
    res.json({ project: result.project });
  });

  return router;
}
