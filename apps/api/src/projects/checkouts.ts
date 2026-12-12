import type { Prisma, PrismaClient } from "../generated/prisma/client.js";
import { ProjectCheckoutStatus } from "../generated/prisma/enums.js";
import { contactRunner, requestRunnerCheckout, watchRunnerAvailability } from "../runner/client.js";
import { runnerSocketPath } from "../runner/protocol.js";
import { githubCloneUrl } from "./repository.js";

export const checkoutClaimTimeoutMs = 2 * 60_000;

export async function processProjectCheckout(db: PrismaClient, githubId: string, socketPath: string): Promise<"continue" | number | undefined> {
  const available = {
    owner: { githubId },
    OR: [
      { checkoutStatus: ProjectCheckoutStatus.QUEUED },
      { checkoutStatus: ProjectCheckoutStatus.CLONING, checkoutAt: { lte: new Date(Date.now() - checkoutClaimTimeoutMs) } },
    ],
  } satisfies Prisma.ProjectWhereInput;
  const project = await db.project.findFirst({
    where: available,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, repositoryUrl: true, previousCheckoutUrl: true },
  });
  if (!project) {
    const active = await db.project.findFirst({
      where: { owner: { githubId }, checkoutStatus: ProjectCheckoutStatus.CLONING, checkoutAt: { not: null } },
      orderBy: { checkoutAt: "asc" },
      select: { checkoutAt: true },
    });
    return active?.checkoutAt ? active.checkoutAt.getTime() + checkoutClaimTimeoutMs : undefined;
  }

  const runner = await contactRunner(socketPath, "status");
  if (runner.code !== 200 || runner.body.state !== "running") return;

  const claimedAt = new Date();
  const claimed = await db.project.updateMany({
    where: { ...available, id: project.id, repositoryUrl: project.repositoryUrl },
    data: { checkoutStatus: ProjectCheckoutStatus.CLONING, checkoutAt: claimedAt },
  });
  if (!claimed.count) return "continue";

  const repositoryUrl = githubCloneUrl(project.repositoryUrl);
  const result = repositoryUrl ? await requestRunnerCheckout(socketPath, {
    id: project.id, repositoryUrl, previousCheckoutUrl: project.previousCheckoutUrl ?? undefined,
  }) : "failed";
  if (result === "interrupted") return claimedAt.getTime() + checkoutClaimTimeoutMs;

  const status = { ready: ProjectCheckoutStatus.READY, queued: ProjectCheckoutStatus.QUEUED, failed: ProjectCheckoutStatus.FAILED }[result];
  await db.project.updateMany({
    where: { id: project.id, checkoutStatus: ProjectCheckoutStatus.CLONING, checkoutAt: claimedAt },
    data: { checkoutStatus: status, checkoutAt: null, previousCheckoutUrl: result === "ready" ? null : undefined },
  });
  return result === "queued" ? undefined : "continue";
}

export function createProjectCheckoutWorker(db: PrismaClient, githubId: string, socketPath = runnerSocketPath()) {
  let stopWatching: (() => void) | undefined;
  let retry: NodeJS.Timeout | undefined;
  let draining = false;
  let requested = false;

  async function drain() {
    draining = true;
    try {
      while (requested && stopWatching) {
        requested = false;
        const next = await processProjectCheckout(db, githubId, socketPath);
        if (next === "continue") requested = true;
        if (typeof next === "number") scheduleWake(Math.max(0, next - Date.now()));
      }
    } catch {
      console.error("DevHive could not process a project checkout");
      scheduleWake(30_000);
    } finally {
      draining = false;
      if (requested && stopWatching) void drain();
    }
  }

  function wake() {
    if (!stopWatching) return;
    clearTimeout(retry);
    requested = true;
    if (!draining) void drain();
  }

  function scheduleWake(delay: number) {
    if (stopWatching && !requested) retry = setTimeout(wake, delay).unref();
  }

  return {
    start(onHelperUnavailable?: () => void) {
      stopWatching ??= watchRunnerAvailability(socketPath, wake, onHelperUnavailable);
    },
    wake,
    stop() {
      stopWatching?.();
      stopWatching = undefined;
      clearTimeout(retry);
      requested = false;
    },
  };
}
