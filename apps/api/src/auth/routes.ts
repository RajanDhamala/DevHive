import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Router, type CookieOptions } from "express";
import { z } from "zod";
import type { PrismaClient } from "../generated/prisma/client.js";
import { githubCallbackPath, type AuthConfig } from "./config.js";
import { encryptGitHubToken } from "./github-token.js";
import { githubAuthorizeUrl, type AuthenticateGitHub } from "./github.js";
import { getCurrentOwner, ownerSessionCookie, readSession, sessionLifetimeSeconds, signSession } from "./session.js";

const loginAttemptLifetimeMs = 10 * 60 * 1000;
const loginState = z.string().regex(/^[a-zA-Z0-9_-]{43}$/);
const githubCode = z.string().min(1).max(512);

function sha256(value: string) {
  return createHash("sha256").update(value).digest("base64url");
}

export function createAuthRouter(
  db: PrismaClient,
  config: AuthConfig,
  authenticateGitHub: AuthenticateGitHub,
) {
  const router = Router();
  const cookiePrefix = config.secureCookies ? "__Host-" : "";
  const attemptCookie = `${cookiePrefix}devhive_github_login`;
  const sessionCookie = ownerSessionCookie(config);
  const cookieOptions: CookieOptions = {
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: "lax",
    path: "/",
  };
  const attemptCookieOptions: CookieOptions = config.secureCookies
    ? cookieOptions
    : { ...cookieOptions, path: githubCallbackPath };

  router.use((_req, res, next) => {
    res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
    next();
  });

  router.get("/github", async (_req, res) => {
    const state = randomBytes(32).toString("base64url");
    const codeVerifier = randomBytes(32).toString("base64url");
    const now = new Date();
    await db.loginAttempt.deleteMany({ where: { expiresAt: { lte: now } } });
    const attempt = await db.loginAttempt.create({
      data: {
        stateHash: sha256(state),
        codeVerifier,
        expiresAt: new Date(now.getTime() + loginAttemptLifetimeMs),
      },
    });

    res.cookie(attemptCookie, attempt.id, {
      ...attemptCookieOptions,
      maxAge: loginAttemptLifetimeMs,
    });
    res.redirect(githubAuthorizeUrl(config, state, sha256(codeVerifier)));
  });

  router.get("/github/callback", async (req, res) => {
    const attemptId = z.uuid().safeParse(req.cookies[attemptCookie]);
    const state = loginState.safeParse(req.query.state);
    const dashboard = (error?: string) =>
      `${config.webOrigin}/${error ? `?auth=${error}` : ""}`;

    if (!attemptId.success || !state.success) {
      res.redirect(dashboard("invalid-callback"));
      return;
    }

    // Only the request that consumes the browser's attempt may exchange the code.
    const attemptFilter = {
      id: attemptId.data,
      stateHash: sha256(state.data),
      expiresAt: { gt: new Date() },
    };
    const attempt = await db.loginAttempt.findUnique({ where: attemptFilter });
    if (!attempt || !(await db.loginAttempt.deleteMany({ where: attemptFilter })).count) {
      res.redirect(dashboard("invalid-callback"));
      return;
    }

    res.clearCookie(attemptCookie, attemptCookieOptions);
    const code = githubCode.safeParse(req.query.code);
    if (!code.success || req.query.error) {
      res.redirect(dashboard(req.query.error === "access_denied" ? "cancelled" : "invalid-callback"));
      return;
    }

    let identity;
    try {
      identity = await authenticateGitHub(code.data, attempt.codeVerifier);
    } catch {
      res.redirect(dashboard("github-error"));
      return;
    }

    if (identity.githubId !== config.ownerGithubId) {
      res.redirect(dashboard("owner-required"));
      return;
    }

    const previousSession = readSession(config.jwtSecret, req.cookies[sessionCookie]);
    const now = new Date();
    const { githubId, githubLogin, contributionAccess } = identity;
    const sessionId = randomUUID();
    const session = await db.$transaction(async (tx) => {
      const user = await tx.user.upsert({
        where: { githubId },
        create: { githubId, githubLogin },
        update: { githubLogin, lastLoginAt: now },
      });

      await tx.ownerSession.deleteMany({ where: { expiresAt: { lte: now } } });
      if (previousSession) {
        await tx.ownerSession.deleteMany({ where: previousSession });
      }

      return tx.ownerSession.create({
        data: {
          id: sessionId,
          userId: user.id,
          expiresAt: new Date(now.getTime() + sessionLifetimeSeconds * 1000),
          encryptedGitHubToken: contributionAccess
            ? encryptGitHubToken(config.jwtSecret, sessionId, contributionAccess.token)
            : null,
          githubTokenExpiresAt: contributionAccess?.expiresAt,
        },
      });
    });

    res.cookie(sessionCookie, signSession(config.jwtSecret, session.userId, session.id), {
      ...cookieOptions,
      maxAge: sessionLifetimeSeconds * 1000,
    });
    res.redirect(dashboard());
  });

  router.get("/me", async (req, res) => {
    const user = await getCurrentOwner(db, config, req.cookies[sessionCookie]);

    if (!user) {
      res.status(401).json({ error: "Sign in required" });
      return;
    }

    res.json({ user });
  });

  router.post("/logout", async (req, res) => {
    if (req.get("Origin") !== config.webOrigin) {
      res.status(403).json({ error: "Invalid request origin" });
      return;
    }

    const session = readSession(config.jwtSecret, req.cookies[sessionCookie]);
    if (session) {
      await db.ownerSession.deleteMany({ where: session });
    }

    res.clearCookie(sessionCookie, cookieOptions).sendStatus(204);
  });

  return router;
}
