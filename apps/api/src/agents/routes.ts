import { Router } from "express";
import { z } from "zod";
import type { PrismaClient } from "../generated/prisma/client.js";
import { createAgent, listAgents, newAgent, revokeAgent } from "./service.js";

export function createAgentsRouter(db: PrismaClient) {
  const router = Router();

  router.get("/", async (req, res) => {
    const agents = await listAgents(db, res.locals.ownerId);
    res.json({ agents, mcpUrl: `http://127.0.0.1:${req.socket.localPort}/mcp` });
  });

  router.post("/", async (req, res) => {
    const input = newAgent.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: "Enter an agent name up to 80 characters, a client and a project." });
      return;
    }
    const result = await createAgent(db, res.locals.ownerId, input.data);
    if (!result) {
      res.status(404).json({ error: "Project not found." });
      return;
    }
    res.status(201).json(result);
  });

  router.delete("/:id", async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    if (!id.success || !await revokeAgent(db, res.locals.ownerId, id.data)) {
      res.status(404).json({ error: "Agent not found." });
      return;
    }
    res.sendStatus(204);
  });

  return router;
}
