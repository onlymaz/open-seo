/**
 * Autonomous Agency Scheduler.
 *
 * Provides perception and scheduling heuristics to evaluate connected OpenSEO
 * projects and autonomously kick off missions when trigger conditions are met:
 * 1. Schedule cadence intervals (e.g. 24h or 168h periodic review).
 * 2. Search Console signals (e.g. newly discovered striking-distance CTR opportunities).
 */
import { sort } from "remeda";
import { z } from "zod";
import { startRun } from "./director";
import { tickRun } from "./orchestrator";
import { appendEvent } from "./events";
import type { AgencyBillingContext, AgencyDeps, AgencyRun } from "./types";

const missionKindSchema = z.enum(["striking_distance", "technical_audit"]);
type MissionKind = z.infer<typeof missionKindSchema>;

export interface ProjectCadenceConfig {
  projectId: string;
  gscSiteUrl: string;
  intervalHours: number;
  autoApproveRiskThreshold?: "low" | "none";
  enabledMissions: Array<"striking_distance" | "technical_audit">;
}

interface ScheduledMissionTrigger {
  projectId: string;
  kind: "striking_distance" | "technical_audit";
  reason: string;
  targetUrl: string;
  triggeredAt: string;
}

interface AutonomousDecision {
  shouldRun: boolean;
  reason: string;
  plannedObjective?: string;
  trigger?: ScheduledMissionTrigger;
}

/**
 * Evaluates whether an autonomous SEO mission should be scheduled for a project.
 *
 * Rules:
 * 1. If striking distance count >= 1 and striking_distance mission is enabled:
 *    triggers striking-distance mission immediately.
 * 2. If no previous run exists or time elapsed > intervalHours:
 *    recommends trigger for an enabled mission (prioritizing technical_audit for periodic cadences).
 * 3. Otherwise:
 *    does not run.
 */
export function evaluateProjectSchedule(
  config: ProjectCadenceConfig,
  lastRunAt: Date | null,
  gscDataSummary?: { totalQueries: number; strikingDistanceCount: number },
  now: Date = new Date(),
): AutonomousDecision {
  if (!config.enabledMissions || config.enabledMissions.length === 0) {
    return {
      shouldRun: false,
      reason: "No missions enabled for project.",
    };
  }

  // Priority Trigger: striking-distance opportunities ready in GSC
  if (
    gscDataSummary &&
    gscDataSummary.strikingDistanceCount >= 1 &&
    config.enabledMissions.includes("striking_distance")
  ) {
    const reason = `Found ${gscDataSummary.strikingDistanceCount} striking-distance queries ready for CTR optimization.`;
    const trigger: ScheduledMissionTrigger = {
      projectId: config.projectId,
      kind: "striking_distance",
      reason,
      targetUrl: config.gscSiteUrl,
      triggeredAt: now.toISOString(),
    };
    return {
      shouldRun: true,
      reason,
      plannedObjective: `Optimize striking-distance CTR opportunities for ${config.gscSiteUrl}`,
      trigger,
    };
  }

  // Cadence Trigger: no previous run exists OR time elapsed > intervalHours
  const isInitialRun = lastRunAt === null;
  const elapsedMs = lastRunAt ? now.getTime() - lastRunAt.getTime() : 0;
  const elapsedHours = elapsedMs / (1000 * 60 * 60);
  const isCadenceDue = isInitialRun || elapsedHours >= config.intervalHours;

  if (isCadenceDue) {
    const missionKind: "striking_distance" | "technical_audit" =
      config.enabledMissions.includes("technical_audit")
        ? "technical_audit"
        : "striking_distance";

    const reason = isInitialRun
      ? `No previous run exists; initial cadence trigger.`
      : `Cadence interval reached (${elapsedHours.toFixed(1)}h elapsed >= ${config.intervalHours}h interval).`;

    const plannedObjective =
      missionKind === "technical_audit"
        ? `Comprehensive technical site audit for ${config.gscSiteUrl}`
        : `Optimize striking-distance CTR opportunities for ${config.gscSiteUrl}`;

    const trigger: ScheduledMissionTrigger = {
      projectId: config.projectId,
      kind: missionKind,
      reason,
      targetUrl: config.gscSiteUrl,
      triggeredAt: now.toISOString(),
    };

    return {
      shouldRun: true,
      reason,
      plannedObjective,
      trigger,
    };
  }

  return {
    shouldRun: false,
    reason: `Cadence interval has not elapsed (${elapsedHours.toFixed(1)}h elapsed < ${config.intervalHours}h interval) and no priority triggers detected.`,
  };
}

/**
 * Inspects connected project cadence configurations, determines which projects
 * meet trigger criteria, starts autonomous agency missions, and advances them
 * through the initial specialist collection phase.
 */
export async function scheduleAutonomousMissions(
  deps: AgencyDeps,
  configs: ProjectCadenceConfig[],
  options?: {
    billing?: AgencyBillingContext;
    actorUserId?: string;
  },
): Promise<AgencyRun[]> {
  const scheduledRuns: AgencyRun[] = [];
  const actorUserId = options?.actorUserId ?? "autonomous_scheduler";

  for (const config of configs) {
    // Check last run timestamps from store
    const runs = await deps.store.listRuns(config.projectId, 20);
    const sortedRuns = sort(
      runs,
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
    const lastRun = sortedRuns[0] ?? null;
    const lastRunAt = lastRun ? new Date(lastRun.createdAt) : null;

    // Check GSC summary if GSC gateway is available and striking distance is enabled
    let gscDataSummary:
      | { totalQueries: number; strikingDistanceCount: number }
      | undefined;
    if (deps.gsc && config.enabledMissions.includes("striking_distance")) {
      try {
        const performanceRows = await deps.gsc.getPerformance({
          projectId: config.projectId,
        });
        const candidates = performanceRows.filter((row) => {
          return (
            row.position >= 4.0 &&
            row.position <= 20.0 &&
            row.impressions >= 50 &&
            row.query.trim().length > 0
          );
        });
        gscDataSummary = {
          totalQueries: performanceRows.length,
          strikingDistanceCount: candidates.length,
        };
      } catch {
        // Fall back to cadence check on GSC error
      }
    }

    const now = deps.now();
    const decision = evaluateProjectSchedule(
      config,
      lastRunAt,
      gscDataSummary,
      now,
    );

    if (!decision.shouldRun) {
      continue;
    }

    // Skip if an open run already exists for this project and URL
    const openRun = await deps.store.findOpenRun(
      config.projectId,
      config.gscSiteUrl,
    );
    if (openRun) {
      continue;
    }

    const missionKind = decision.trigger?.kind ?? "technical_audit";
    const objectiveKind =
      missionKind === "striking_distance" ? "striking_distance" : "site_audit";
    const objective =
      decision.plannedObjective ??
      (missionKind === "striking_distance"
        ? `Optimize striking-distance CTR opportunities for ${config.gscSiteUrl}`
        : `Comprehensive technical site audit for ${config.gscSiteUrl}`);

    // Kick off the mission
    const { run, created } = await startRun(deps, {
      projectId: config.projectId,
      objective,
      targetUrl: config.gscSiteUrl,
      actorUserId,
      objectiveKind,
    });

    if (!created) {
      continue;
    }

    // Record scheduler trigger event
    await appendEvent(deps, {
      runId: run.id,
      type: "autonomous_schedule_triggered",
      message: decision.reason,
      data: {
        trigger: decision.trigger,
        intervalHours: config.intervalHours,
        enabledMissions: config.enabledMissions,
      },
    });

    // Advance the mission through initial specialist collection
    await tickRun(
      deps,
      run.id,
      options?.billing ? { billing: options.billing } : {},
    );

    const updated = (await deps.store.getRun(run.id)) ?? run;
    scheduledRuns.push(updated);
  }

  return scheduledRuns;
}
