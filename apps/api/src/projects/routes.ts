import { Router, type ErrorRequestHandler, type Request, type Response } from "express";
import { z } from "zod";
import type { AuthConfig } from "../auth/config.js";
import { requireOwner } from "../auth/owner.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { RepositoryError, type GitHubRepositories } from "../github/repositories.js";
import { generationInput, startGeneration } from "./generation.js";
import { planReview, reviewPlan } from "./execution-plan.js";
import { changeProjectRepository, createProjectAndRepository, destinationRepositoryInput, projectWithNewRepository, readProjectRepository, repositoryDeletion, repositoryRename, setProjectDestination, withRepositoryManagement } from "./repository-management.js";
import { githubCloneUrl } from "./repository.js";
import {
  createProject, getProject, listProjects, newProject, projectBriefUpdate, projectRoadmapUpdate, projectStatusUpdate,
  queueProjectCheckout, reviewRoadmapDraft, roadmapReview, updateProjectBrief, updateProjectRoadmap, updateProjectStatus,
} from "./service.js";

export function createProjectsRouter(db: PrismaClient, config: AuthConfig, wakeProjectCheckouts: () => void, github?: GitHubRepositories) {
  const router = Router();
  router.use(requireOwner(db, config));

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

  const generate = (kind: "roadmap" | "execution") => async (req: Request, res: Response) => {
    const id = z.uuid().safeParse(req.params.id);
    const input = generationInput.safeParse(req.body);
    if (!id.success || !input.success) {
      res.status(400).json({ error: "Choose Codex or Claude Code and the current roadmap revision." });
      return;
    }
    const result = await startGeneration(db, res.locals.ownerId, id.data, input.data, kind);
    if (result.status === 202) res.status(202).json({ accepted: true });
    else res.status(result.status).json({ error: result.error });
  };
  router.post("/:id/roadmap-generation", generate("roadmap"));
  router.post("/:id/execution-plan-generation", generate("execution"));

  router.post("/:id/execution-plan", async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    const input = planReview.safeParse(req.body);
    if (!id.success || !input.success) {
      const issue = input.error?.issues[0];
      const index = issue?.path[1];
      const prefix = typeof index === "number" ? `Task ${index + 1} (${String(issue?.path[2] ?? "details")}) — ` : "";
      res.status(400).json({ error: prefix + (issue?.message ?? "Invalid project or plan.") });
      return;
    }
    const result = await reviewPlan(db, res.locals.ownerId, id.data, input.data);
    if (result === "missing") res.status(404).json({ error: "Project not found." });
    else if (result === "conflict") res.status(409).json({ error: "This plan was changed or reviewed. Reopen it to see the latest version." });
    else if (result === "stale") res.status(409).json({ error: "The roadmap changed. Discard this plan and generate a new one." });
    else res.sendStatus(204);
  });

  router.post("/:id/roadmap-draft", async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    const input = roadmapReview.safeParse(req.body);
    if (!id.success || !input.success) {
      res.status(400).json({ error: "Invalid project or draft review." });
      return;
    }
    const result = await reviewRoadmapDraft(db, res.locals.ownerId, id.data, input.data);
    if (result === "missing") res.status(404).json({ error: "Project not found." });
    else if (result === "resolved") res.status(409).json({ error: "This draft is no longer awaiting review." });
    else if (result === "conflict") res.status(409).json({ error: "The saved roadmap changed. Request a new draft." });
    else res.sendStatus(204);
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
