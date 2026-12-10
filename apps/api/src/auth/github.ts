import { Octokit } from "@octokit/core";
import { z } from "zod";
import type { AuthConfig } from "./config.js";

const tokenResponse = z.object({
  access_token: z.string().min(1),
  scope: z.string().optional(),
  expires_in: z.number().int().nonnegative().optional(),
});
const userResponse = z.object({
  id: z.number().int().positive().refine(Number.isSafeInteger),
  login: z.string().min(1).max(100),
});

export type GitHubIdentity = {
  githubId: string;
  githubLogin: string;
  contributionAccess?: { token: string; expiresAt?: Date };
};

export type AuthenticateGitHub = (
  code: string,
  codeVerifier: string,
) => Promise<GitHubIdentity>;

export function githubAuthorizeUrl(config: AuthConfig, state: string, challenge: string) {
  const url = new URL("https://github.com/login/oauth/authorize");
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.callbackUrl,
    scope: "read:user",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    allow_signup: "false",
  }).toString();
  return url.href;
}

export function githubAuthenticator(config: AuthConfig): AuthenticateGitHub {
  return async (code, codeVerifier) => {
    const response = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        code_verifier: codeVerifier,
        redirect_uri: config.callbackUrl,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      throw new Error("GitHub rejected the token exchange");
    }

    const { access_token: token, scope, expires_in: expiresIn } = tokenResponse.parse(await response.json());
    const github = new Octokit({ auth: token, userAgent: "DevHive" });
    const { data } = await github.request("GET /user", {
      request: { signal: AbortSignal.timeout(10_000) },
    });
    const identity = userResponse.parse(data);

    const granted = scope?.split(/[\s,]+/).filter(Boolean);
    const contributionAccess = granted?.length === 1 && granted[0] === "read:user"
      ? { token, expiresAt: expiresIn === undefined ? undefined : new Date(Date.now() + expiresIn * 1000) }
      : undefined;

    return { githubId: String(identity.id), githubLogin: identity.login, contributionAccess };
  };
}
