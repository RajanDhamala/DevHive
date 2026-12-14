import { Router } from "express";
import { z } from "zod";
import type { AuthConfig } from "../auth/config.js";
import { getCurrentOwner, ownerSessionCookie } from "../auth/session.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { createTask, listTasks, newTask, taskStatusUpdate, updateTaskStatus } from "./service.js";

export function createTasksRouter(db: PrismaClient, config: AuthConfig) {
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
    const tasks = await listTasks(db, res.locals.ownerId);
    res.json({ tasks });
  });

  router.post("/", async (req, res) => {
    const input = newTask.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: input.error.issues[0]?.message ?? "Invalid task details." });
      return;
    }

    const task = await createTask(db, res.locals.ownerId, input.data);
    if (!task) {
      res.status(404).json({ error: "Project not found." });
      return;
    }
    res.status(201).json({ task });
  });

  router.patch("/:id/status", async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    const input = taskStatusUpdate.safeParse(req.body);
    if (!id.success || !input.success) {
      res.status(400).json({ error: "Invalid task or status." });
      return;
    }

    const task = await updateTaskStatus(db, res.locals.ownerId, id.data, input.data.status);
    if (!task) {
      res.status(404).json({ error: "Task not found." });
      return;
    }
    if ("error" in task) {
      res.status(409).json(task);
      return;
    }
    res.json({ task });
  });

  return router;
}
