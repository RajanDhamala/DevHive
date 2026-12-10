import { z } from "zod";

export const githubCallbackPath = "/api/auth/github/callback";

const callbackUrl = z.url().refine((value) => {
  const url = new URL(value);
  const loopbackHttp = url.protocol === "http:" && url.hostname === "127.0.0.1";

  return (
    (url.protocol === "https:" || loopbackHttp) &&
    url.pathname === githubCallbackPath &&
    !url.username && !url.password && !url.search && !url.hash
  );
});

const environment = z.object({
  CLIENT_ID: z.string().trim().min(1),
  CLIENT_SECRET: z.string().min(1),
  DATABASE_URL: z.string().min(1),
  GITHUB_OWNER_ID: z.string().regex(/^[1-9]\d*$/),
  GITHUB_CALLBACK_URL: callbackUrl.default(
    `http://127.0.0.1:5173${githubCallbackPath}`,
  ),
  JWT_SECRET: z.string().min(32),
});

export function readAuthConfig(env: NodeJS.ProcessEnv) {
  const result = environment.safeParse(env);

  if (!result.success) {
    const names = result.error.issues.map((issue) => issue.path.join("."));
    throw new Error(`Set valid values for ${names.join(", ")} in apps/api/.env`);
  }

  const settings = result.data;
  const callback = new URL(settings.GITHUB_CALLBACK_URL);
  return {
    clientId: settings.CLIENT_ID,
    clientSecret: settings.CLIENT_SECRET,
    databaseUrl: settings.DATABASE_URL,
    ownerGithubId: settings.GITHUB_OWNER_ID,
    callbackUrl: callback.href,
    webOrigin: callback.origin,
    secureCookies: callback.protocol === "https:",
    jwtSecret: settings.JWT_SECRET,
  };
}

export type AuthConfig = ReturnType<typeof readAuthConfig>;
