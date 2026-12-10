import { Router } from "express";
import type { AuthConfig } from "../auth/config.js";
import { getCurrentOwner, ownerSessionCookie } from "../auth/session.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { contactRunner } from "./client.js";
import { runnerActions, runnerSocketPath } from "./protocol.js";

export function createRunnerRouter(db: PrismaClient, config: AuthConfig) {
  const router = Router();
  const sessionCookie = ownerSessionCookie(config);
  const socket = runnerSocketPath();

  router.use(async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    const owner = await getCurrentOwner(db, config, req.cookies[sessionCookie]);
    if (!owner) {
      res.status(401).json({ error: "Sign in required" });
      return;
    }
    if (req.method === "POST" && req.get("Origin") !== config.webOrigin) {
      res.status(403).json({ error: "Invalid request origin" });
      return;
    }
    if (req.url.includes("?") || req.get("Transfer-Encoding") || Number(req.get("Content-Length") ?? 0) > 0) {
      res.status(400).json({ error: "Runner endpoints take no parameters." });
      return;
    }
    next();
  });

  router.get("/status", async (_req, res) => {
    const { code, body } = await contactRunner(socket, "status");
    res.status(code).json(body);
  });

  for (const action of runnerActions) {
    router.post(`/${action}`, async (_req, res) => {
      const { code, body } = await contactRunner(socket, action);
      res.status(code).json(body);
    });
  }

  return router;
}
