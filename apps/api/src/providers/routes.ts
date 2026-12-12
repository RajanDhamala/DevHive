import { Router, type ErrorRequestHandler } from "express";
import type { AuthConfig } from "../auth/config.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { createProviderService, ProviderError, providerInput, providerName } from "./service.js";

export function createProvidersRouter(db: PrismaClient, config: AuthConfig, send = fetch) {
  const router = Router();
  const providers = createProviderService(db, config.jwtSecret, send);

  router.get("/", async (_req, res) => {
    res.json({ providers: await providers.list(res.locals.owner.id) });
  });

  router.param("provider", (req, res, next, value) => {
    const provider = providerName.safeParse(value);
    if (!provider.success) {
      res.status(400).json({ error: "Choose DeepSeek or OpenRouter." });
      return;
    }
    if (req.method !== "PUT" && (req.get("Transfer-Encoding") || Number(req.get("Content-Length")) > 0)) {
      res.status(400).json({ error: "This operation accepts no request body." });
      return;
    }
    res.locals.provider = provider.data;
    next();
  });

  router.put("/:provider", async (req, res) => {
    const input = providerInput.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: "Enter a valid provider API key." });
      return;
    }
    res.json(await providers.verify(res.locals.owner.id, res.locals.provider, input.data.apiKey));
  });

  router.post("/:provider/test", async (_req, res) => {
    res.json(await providers.verify(res.locals.owner.id, res.locals.provider));
  });

  router.delete("/:provider", async (_req, res) => {
    await providers.disconnect(res.locals.owner.id, res.locals.provider);
    res.sendStatus(204);
  });

  router.use(((error, _req, res, next) => {
    if (error instanceof ProviderError) res.status(error.status).json({ error: error.message });
    else next(error);
  }) satisfies ErrorRequestHandler);
  return router;
}
