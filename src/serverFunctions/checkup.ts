import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { loadCheckup } from "@/server/features/checkup/loadCheckup";
import {
  getCheckupSchedule,
  setCheckupSchedule,
} from "@/server/features/checkup/autopilotRuntime";
import { requireProjectContext } from "@/serverFunctions/middleware";

export type { CheckupIssueView } from "@/server/features/checkup/loadCheckup";

export const getCheckup = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(z.object({ projectId: z.string().min(1) }))
  .handler(({ context }) =>
    loadCheckup({ id: context.projectId, domain: context.project.domain }),
  );

export type CheckupView = Awaited<ReturnType<typeof getCheckup>>;

function viewSchedule(
  schedule: Awaited<ReturnType<typeof getCheckupSchedule>>,
) {
  return schedule
    ? {
        enabled: true as const,
        nextCheckAt: schedule.nextCheckAt,
        lastErrorCode: schedule.lastErrorCode,
      }
    : { enabled: false as const, nextCheckAt: null, lastErrorCode: null };
}

export const getCheckupAutopilot = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(z.object({ projectId: z.string().min(1) }))
  .handler(async ({ context }) =>
    viewSchedule(await getCheckupSchedule(context.projectId)),
  );

export const setCheckupAutopilot = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(z.object({ projectId: z.string().min(1), enabled: z.boolean() }))
  .handler(async ({ data, context }) =>
    viewSchedule(
      await setCheckupSchedule({
        projectId: context.projectId,
        enabled: data.enabled,
        userId: context.userId,
        userEmail: context.userEmail,
      }),
    ),
  );
