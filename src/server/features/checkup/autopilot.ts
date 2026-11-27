/**
 * Weekly autopilot for the Website check-up.
 *
 * Every five minutes the cron asks for schedules whose next check is due,
 * claims each one by moving its next check forward (compare-and-set on the
 * value it read, so two overlapping ticks can't both start a check), then
 * starts the same free site audit the "Check again" button starts.
 *
 * A failed start never retries in a loop: the schedule has already moved on a
 * full interval, and the error code is kept on the row for the page to show.
 * Nothing here publishes, emails, or changes the site.
 */

export const CHECKUP_PAGES = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

export type CheckupSchedule = {
  projectId: string;
  intervalDays: number;
  nextCheckAt: string;
  lastAuditId: string | null;
  lastErrorCode: string | null;
  enabledByUserId: string;
  enabledByEmail: string;
};

export type AutopilotDeps = {
  now: () => Date;
  listDue: (nowIso: string, limit: number) => Promise<CheckupSchedule[]>;
  /** Move nextCheckAt from `observed` to `next`; false if another tick won. */
  claim: (
    projectId: string,
    observed: string,
    next: string,
  ) => Promise<boolean>;
  recordResult: (
    projectId: string,
    result: { auditId: string | null; errorCode: string | null },
  ) => Promise<void>;
  /** The project's site, or null when it has none to check. */
  siteFor: (
    projectId: string,
  ) => Promise<{ domain: string; organizationId: string } | null>;
  startCheck: (input: {
    projectId: string;
    organizationId: string;
    userId: string;
    userEmail: string;
    startUrl: string;
  }) => Promise<{ auditId: string }>;
};

export function nextCheckAfter(from: Date, intervalDays: number): string {
  return new Date(
    from.getTime() + Math.max(1, intervalDays) * DAY_MS,
  ).toISOString();
}

type AutopilotOutcome =
  | { projectId: string; result: "started"; auditId: string }
  | {
      projectId: string;
      result: "skipped";
      reason: "claimed_elsewhere" | "no_site";
    }
  | { projectId: string; result: "failed"; errorCode: string };

function errorCodeOf(error: unknown): string {
  if (error && typeof error === "object" && "code" in error) {
    const { code } = error;
    if (typeof code === "string") return code;
  }
  if (error instanceof Error && /^[A-Z_]+$/.test(error.message))
    return error.message;
  return "CHECK_START_FAILED";
}

export async function runDueCheckups(
  deps: AutopilotDeps,
  options: { limit?: number } = {},
): Promise<AutopilotOutcome[]> {
  const now = deps.now();
  const due = await deps.listDue(now.toISOString(), options.limit ?? 5);
  const outcomes: AutopilotOutcome[] = [];

  for (const schedule of due) {
    const next = nextCheckAfter(now, schedule.intervalDays);
    if (!(await deps.claim(schedule.projectId, schedule.nextCheckAt, next))) {
      outcomes.push({
        projectId: schedule.projectId,
        result: "skipped",
        reason: "claimed_elsewhere",
      });
      continue;
    }

    const site = await deps.siteFor(schedule.projectId);
    if (!site) {
      await deps.recordResult(schedule.projectId, {
        auditId: null,
        errorCode: "NO_WEBSITE",
      });
      outcomes.push({
        projectId: schedule.projectId,
        result: "skipped",
        reason: "no_site",
      });
      continue;
    }

    try {
      const { auditId } = await deps.startCheck({
        projectId: schedule.projectId,
        organizationId: site.organizationId,
        userId: schedule.enabledByUserId,
        userEmail: schedule.enabledByEmail,
        startUrl: `https://${site.domain}`,
      });
      await deps.recordResult(schedule.projectId, { auditId, errorCode: null });
      outcomes.push({
        projectId: schedule.projectId,
        result: "started",
        auditId,
      });
    } catch (error) {
      const errorCode = errorCodeOf(error);
      await deps.recordResult(schedule.projectId, { auditId: null, errorCode });
      outcomes.push({
        projectId: schedule.projectId,
        result: "failed",
        errorCode,
      });
    }
  }
  return outcomes;
}
