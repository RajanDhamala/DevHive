import { Router, type ErrorRequestHandler, type Request, type Response } from "express";
import { z } from "zod";
import type { AuthConfig } from "../auth/config.js";
import { getCurrentOwner, ownerSessionCookie } from "../auth/session.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { RepositoryError, type GitHubRepositories } from "../github/repositories.js";
import { changeProjectRepository, createProjectAndRepository, destinationRepositoryInput, projectWithNewRepository, readProjectRepository, repositoryDeletion, repositoryRename, setProjectDestination, withRepositoryManagement } from "./repository-management.js";
import { githubCloneUrl } from "./repository.js";
import {
  createProject, getProject, listProjects, newProject, projectBriefUpdate, projectRoadmapUpdate, projectStatusUpdate, queueProjectCheckout, updateProjectBrief, updateProjectRoadmap, updateProjectStatus,
} from "./service.js";

export function createProjectsRouter(db: PrismaClient, config: AuthConfig, wakeProjectCheckouts: () => void, github?: GitHubRepositories) {
  const router = Router();
  const sessionCookie = ownerSessionCookie(config);

  router.use(async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    const owner = await getCurrentOwner(db, config, req.cookies[sessionCookie]);
    if (!owner) {
      res.status(401).json({ error: "Sign in required" });
      return;
    }
    if (["POST", "PATCH", "DELETE"].includes(req.method) && req.get("Origin") !== config.webOrigin) {
      res.status(403).json({ error: "Invalid request origin" });
      return;
    }
    res.locals.ownerId = owner.id;
    res.locals.owner = owner;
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
    res.json({ project: withRepositoryManagement(project, github) });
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

  router.post("/with-repository", async (req, res) => {
    const input = projectWithNewRepository.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: input.error.issues[0]?.message ?? "Invalid project or repository details." });
      return;
    }
    const project = await createProjectAndRepository(db, res.locals.owner, github, input.data);
    wakeProjectCheckouts();
    res.status(201).json({ project });
  });

  router.get("/:id/repository", async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: "Invalid project." });
      return;
    }
    const repository = await readProjectRepository(db, res.locals.owner, id.data, github);
    res.json({ repository });
  });

  router.post("/:id/destination-repository", async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    const input = destinationRepositoryInput.safeParse(req.body);
    if (!id.success || !input.success) {
      res.status(400).json({ error: "Enter a GitHub repository URL or valid details for a new destination repository." });
      return;
    }
    const project = await setProjectDestination(db, res.locals.owner, id.data, github, input.data);
    res.status(201).json({ project: withRepositoryManagement(project, github) });
  });

  router.route("/:id/repository").patch(updateRepository).delete(updateRepository);

  async function updateRepository(req: Request, res: Response) {
    const id = z.uuid().safeParse(req.params.id);
    const input = (req.method === "DELETE" ? repositoryDeletion : repositoryRename).safeParse(req.body);
    if (!id.success || !input.success) {
      res.status(400).json({ error: input.error?.issues[0]?.message ?? "Invalid project or repository details." });
      return;
    }
    const { expected, ...change } = input.data;
    const project = await changeProjectRepository(db, res.locals.owner, id.data, github, expected, change);
    wakeProjectCheckouts();
    res.json({ project: withRepositoryManagement(project, github) });
  }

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
    res.status(202).json({ project: withRepositoryManagement(result.project, github) });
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
    res.json({ project: withRepositoryManagement(result.project, github) });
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
    res.json({ project: withRepositoryManagement(result.project, github) });
  });

  router.use(((error, _req, res, next) => {
    if (error instanceof RepositoryError) {
      res.status(error.status).json({ error: error.message });
    } else {
      next(error);
    }
  }) satisfies ErrorRequestHandler);
  return router;
}
