import jwt from "jsonwebtoken";
import { z } from "zod";
import type { PrismaClient } from "../generated/prisma/client.js";
import type { AuthConfig } from "./config.js";

const issuer = "devhive";
const audience = "devhive-dashboard";
export const sessionLifetimeSeconds = 8 * 60 * 60;

const sessionClaims = z.object({
  sub: z.uuid(),
  jti: z.uuid(),
  exp: z.number(),
});

export function signSession(secret: string, userId: string, sessionId: string) {
  return jwt.sign({}, secret, {
    algorithm: "HS256",
    issuer,
    audience,
    subject: userId,
    jwtid: sessionId,
    expiresIn: sessionLifetimeSeconds,
  });
}

export function readSession(secret: string, token: unknown) {
  if (typeof token !== "string") {
    return undefined;
  }

  try {
    const claims = jwt.verify(token, secret, { algorithms: ["HS256"], issuer, audience });
    const result = sessionClaims.safeParse(claims);
    return result.success ? { userId: result.data.sub, id: result.data.jti } : undefined;
  } catch {
    return undefined;
  }
}

export function ownerSessionCookie(config: AuthConfig) {
  return config.secureCookies ? "__Host-devhive_session" : "devhive_session";
}

export async function getCurrentSession(db: PrismaClient, config: AuthConfig, token: unknown) {
  const session = readSession(config.jwtSecret, token);
  if (!session) return null;

  return db.ownerSession.findUnique({
    where: {
      ...session,
      expiresAt: { gt: new Date() },
      user: { githubId: config.ownerGithubId },
    },
    select: {
      id: true,
      encryptedGitHubToken: true,
      githubTokenExpiresAt: true,
      user: { select: { id: true, githubId: true, githubLogin: true } },
    },
  });
}

export async function getCurrentOwner(db: PrismaClient, config: AuthConfig, token: unknown) {
  const current = await getCurrentSession(db, config, token);
  return current?.user ?? null;
}
