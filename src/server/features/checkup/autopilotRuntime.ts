/**
 * Database and audit wiring for the check-up autopilot. The logic lives in
 * autopilot.ts and is tested against in-memory deps; this file is the only
 * place it meets D1/Postgres and the real audit service.
 */
import { and, asc, eq, lte } from "drizzle-orm";
import { db } from "@/db";
import { checkupSchedules, projects } from "@/db/schema";
import { AuditService } from "@/server/features/audit/services/AuditService";
import {
  CHECKUP_PAGES,
  nextCheckAfter,
  type AutopilotDeps,
  type CheckupSchedule,
} from "./autopilot";

export async function getCheckupSchedule(
  projectId: string,
): Promise<CheckupSchedule | null> {
  const [row] = await db
    .select()
    .from(checkupSchedules)
    .where(eq(checkupSchedules.projectId, projectId))
    .limit(1);
  return row ?? null;
}

/** Turn the autopilot on (first check one interval from now) or off. */
export async function setCheckupSchedule(input: {
  projectId: string;
  enabled: boolean;
  userId: string;
  userEmail: string;
  now?: Date;
}): Promise<CheckupSchedule | null> {
  if (!input.enabled) {
    await db
      .delete(checkupSchedules)
      .where(eq(checkupSchedules.projectId, input.projectId));
    return null;
  }
  const existing = await getCheckupSchedule(input.projectId);
  if (existing) return existing;
  const nowIso = (input.now ?? new Date()).toISOString();
  await db.insert(checkupSchedules).values({
    projectId: input.projectId,
    intervalDays: 7,
    nextCheckAt: nextCheckAfter(input.now ?? new Date(), 7),
    enabledByUserId: input.userId,
    enabledByEmail: input.userEmail,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  return getCheckupSchedule(input.projectId);
}

export function createAutopilotDeps(
  now: () => Date = () => new Date(),
): AutopilotDeps {
  return {
    now,
    listDue: (nowIso, limit) =>
      db
        .select()
        .from(checkupSchedules)
        .where(lte(checkupSchedules.nextCheckAt, nowIso))
        .orderBy(asc(checkupSchedules.nextCheckAt))
        .limit(limit),
    claim: async (projectId, observed, next) => {
      const claimed = await db
        .update(checkupSchedules)
        .set({ nextCheckAt: next, updatedAt: now().toISOString() })
        .where(
          and(
            eq(checkupSchedules.projectId, projectId),
            eq(checkupSchedules.nextCheckAt, observed),
          ),
        )
        .returning({ projectId: checkupSchedules.projectId });
      return claimed.length === 1;
    },
    recordResult: async (projectId, result) => {
      await db
        .update(checkupSchedules)
        .set({
          ...(result.auditId ? { lastAuditId: result.auditId } : {}),
          lastErrorCode: result.errorCode,
          updatedAt: now().toISOString(),
        })
        .where(eq(checkupSchedules.projectId, projectId));
    },
    siteFor: async (projectId) => {
      const [project] = await db
        .select({
          domain: projects.domain,
          organizationId: projects.organizationId,
        })
        .from(projects)
        .where(eq(projects.id, projectId))
        .limit(1);
      return project?.domain
        ? { domain: project.domain, organizationId: project.organizationId }
        : null;
    },
    startCheck: async (input) => {
      const billingCustomer = {
        organizationId: input.organizationId,
        userId: input.userId,
        userEmail: input.userEmail,
        projectId: input.projectId,
      };
      const limitTier =
        await AuditService.resolveAuditLimitTier(billingCustomer);
      return AuditService.startAudit({
        actorUserId: input.userId,
        billingCustomer,
        projectId: input.projectId,
        startUrl: input.startUrl,
        maxPages: CHECKUP_PAGES,
        lighthouseStrategy: "none",
        limitTier,
        renderJavaScript: false,
      });
    },
  };
}
