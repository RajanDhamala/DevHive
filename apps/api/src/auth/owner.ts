import type { RequestHandler } from "express";
import type { PrismaClient } from "../generated/prisma/client.js";
import type { AuthConfig } from "./config.js";
import { getCurrentOwner, ownerSessionCookie } from "./session.js";

export function requireOwner(db: PrismaClient, config: AuthConfig): RequestHandler {
  const sessionCookie = ownerSessionCookie(config);
  return async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    const owner = await getCurrentOwner(db, config, req.cookies[sessionCookie]);
    if (!owner) {
      res.status(401).json({ error: "Sign in required" });
      return;
    }
    if (!["GET", "HEAD"].includes(req.method) && req.get("Origin") !== config.webOrigin) {
      res.status(403).json({ error: "Invalid request origin" });
      return;
    }
    res.locals.owner = owner;
    res.locals.ownerId = owner.id;
    next();
  };
}
