import { TZDate } from "@date-fns/tz";
import { Octokit } from "@octokit/core";
import { Router } from "express";
import { z } from "zod";
import type { AuthConfig } from "../auth/config.js";
import { decryptGitHubToken } from "../auth/github-token.js";
import { getCurrentSession, ownerSessionCookie } from "../auth/session.js";
import type { PrismaClient } from "../generated/prisma/client.js";

const queryParams = z.object({
  range: z.enum(["year", "quarter"]).default("year"),
  timeZone: z.string().max(100).refine((value) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }).default(Intl.DateTimeFormat().resolvedOptions().timeZone),
});
const daysInRange = { year: 365, quarter: 90 } as const;
const calendarResponse = z.object({
  user: z.object({
    databaseId: z.number().int(),
    today: z.object({
      totalCommitContributions: z.number().int().nonnegative(),
    }),
    contributionsCollection: z.object({
      contributionCalendar: z.object({
        totalContributions: z.number().int().nonnegative(),
        weeks: z.array(z.object({
          contributionDays: z.array(z.object({
            date: z.iso.date(),
            weekday: z.number().int().min(0).max(6),
            contributionCount: z.number().int().nonnegative(),
            contributionLevel: z.enum([
              "NONE", "FIRST_QUARTILE", "SECOND_QUARTILE", "THIRD_QUARTILE", "FOURTH_QUARTILE",
            ]),
          })),
        })),
      }),
    }),
  }),
});

const contributionQuery = `
  query DevHiveContributions($login: String!, $from: DateTime!, $dayStart: DateTime!, $dayEnd: DateTime!) {
    user(login: $login) {
      databaseId
      today: contributionsCollection(from: $dayStart, to: $dayEnd) {
        totalCommitContributions
      }
      contributionsCollection(from: $from, to: $dayEnd) {
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays { date weekday contributionCount contributionLevel }
          }
        }
      }
    }
  }
`;

export function contributionDates(now: Date, timeZone: string, range: keyof typeof daysInRange) {
  const date = new TZDate(now, timeZone).toISOString().slice(0, 10);
  // GitHub aggregates these queries by calendar date, so a local-midnight offset can include yesterday's bucket.
  const dayStart = `${date}T00:00:00Z`;
  const dayEnd = `${date}T23:59:59Z`;
  const from = new Date(dayStart);
  from.setUTCDate(from.getUTCDate() - daysInRange[range] + 1);
  return { date, dayStart, dayEnd, from: from.toISOString() };
}

export function createContributionsRouter(db: PrismaClient, config: AuthConfig, token?: string) {
  const router = Router();
  const configuredToken = token?.trim();

  router.get("/contributions", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const session = await getCurrentSession(db, config, req.cookies[ownerSessionCookie(config)]);
    if (!session) {
      res.status(401).json({ error: "Sign in required" });
      return;
    }

    const params = queryParams.safeParse(req.query);
    if (!params.success) {
      res.status(400).json({ error: "Unsupported contribution date range or time zone" });
      return;
    }

    const now = new Date();
    const { encryptedGitHubToken, githubTokenExpiresAt, id, user } = session;
    const sessionToken = !configuredToken && encryptedGitHubToken && (!githubTokenExpiresAt || githubTokenExpiresAt > now)
      ? decryptGitHubToken(config.jwtSecret, id, encryptedGitHubToken)
      : undefined;
    const accessToken = configuredToken || sessionToken;
    if (!accessToken) {
      res.json({ status: "reauth-required" });
      return;
    }

    const github = new Octokit({ auth: accessToken, userAgent: "DevHive" });
    const { range, timeZone } = params.data;
    const { date, from, dayStart, dayEnd } = contributionDates(now, timeZone, range);

    try {
      const response = await github.graphql(contributionQuery, {
        login: user.githubLogin,
        from,
        dayStart,
        dayEnd,
        request: { signal: AbortSignal.timeout(10_000) },
      });
      const record = calendarResponse.parse(response).user;
      if (String(record.databaseId) !== user.githubId) {
        res.status(409).json({ error: "Sign in again to refresh your GitHub username" });
        return;
      }
      const commitCount = record.today.totalCommitContributions;
      const calendar = record.contributionsCollection.contributionCalendar;
      const today = calendar.weeks.flatMap((week) => week.contributionDays).find((day) => day.date === date);
      res.json({
        status: "ready",
        calendar,
        today: {
          date,
          timeZone,
          commitCount,
          hasCommits: commitCount > 0,
          contributionCount: today?.contributionCount ?? 0,
        },
      });
    } catch (error) {
      if (sessionToken && error instanceof Error && "status" in error && error.status === 401) {
        res.json({ status: "reauth-required" });
        return;
      }
      res.status(502).json({ error: "GitHub contributions could not be loaded" });
    }
  });

  return router;
}
