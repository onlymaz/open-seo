import { describe, expect, it } from "vitest";
import {
  evaluateProjectSchedule,
  scheduleAutonomousMissions,
  type ProjectCadenceConfig,
} from "./scheduler";
import {
  BILLING,
  Clock,
  FakeAudit,
  MemoryStore,
  harness,
} from "./agency-test-fixtures";
import type { AgencyDeps, GscGateway } from "./types";
import { startRun } from "./director";

function mockGscGateway(strikingCount = 2): GscGateway {
  return {
    getPerformance: async () => {
      const rows = [
        {
          query: "general company search",
          page: "https://example.com/",
          clicks: 500,
          impressions: 1200,
          ctr: 0.41,
          position: 1.5, // top 3, not striking distance
        },
        {
          query: "irrelevant far term",
          page: "https://example.com/blog",
          clicks: 0,
          impressions: 200,
          ctr: 0,
          position: 45.0, // too far
        },
      ];

      if (strikingCount >= 1) {
        rows.push({
          query: "best enterprise seo platform",
          page: "https://example.com/platform",
          clicks: 35,
          impressions: 1800,
          ctr: 0.019,
          position: 8.4, // striking distance!
        });
      }

      if (strikingCount >= 2) {
        rows.push({
          query: "autonomous seo agent software",
          page: "https://example.com/agent",
          clicks: 12,
          impressions: 950,
          ctr: 0.012,
          position: 12.1, // striking distance!
        });
      }

      return rows;
    },
  };
}

describe("Autonomous Agency Scheduler", () => {
  describe("evaluateProjectSchedule heuristics", () => {
    const baseConfig: ProjectCadenceConfig = {
      projectId: "proj_autoseo_1",
      gscSiteUrl: "https://example.com/",
      intervalHours: 24,
      autoApproveRiskThreshold: "low",
      enabledMissions: ["technical_audit", "striking_distance"],
    };

    it("triggers initial run when no previous run exists", () => {
      const now = new Date("2026-11-20T10:00:00Z");
      const decision = evaluateProjectSchedule(
        baseConfig,
        null,
        undefined,
        now,
      );

      expect(decision.shouldRun).toBe(true);
      expect(decision.reason).toContain("No previous run exists");
      expect(decision.plannedObjective).toContain(
        "Comprehensive technical site audit",
      );
      expect(decision.trigger).toMatchObject({
        projectId: baseConfig.projectId,
        kind: "technical_audit",
        targetUrl: baseConfig.gscSiteUrl,
        triggeredAt: now.toISOString(),
      });
    });

    it("triggers mission when cadence interval has elapsed", () => {
      const now = new Date("2026-11-20T12:00:00Z");
      const lastRunAt = new Date("2026-11-19T10:00:00Z"); // 26 hours ago (interval is 24)

      const decision = evaluateProjectSchedule(
        baseConfig,
        lastRunAt,
        undefined,
        now,
      );

      expect(decision.shouldRun).toBe(true);
      expect(decision.reason).toContain("Cadence interval reached");
      expect(decision.trigger?.kind).toBe("technical_audit");
    });

    it("does not run when cadence interval has not elapsed and no triggers exist", () => {
      const now = new Date("2026-11-20T12:00:00Z");
      const lastRunAt = new Date("2026-11-20T04:00:00Z"); // 8 hours ago

      const decision = evaluateProjectSchedule(
        baseConfig,
        lastRunAt,
        undefined,
        now,
      );

      expect(decision.shouldRun).toBe(false);
      expect(decision.reason).toContain("Cadence interval has not elapsed");
      expect(decision.trigger).toBeUndefined();
    });

    it("triggers striking_distance mission immediately when striking distance queries detected, even within cadence", () => {
      const now = new Date("2026-11-20T12:00:00Z");
      const lastRunAt = new Date("2026-11-20T10:00:00Z"); // Only 2 hours ago!
      const gscSummary = {
        totalQueries: 45,
        strikingDistanceCount: 3,
      };

      const decision = evaluateProjectSchedule(
        baseConfig,
        lastRunAt,
        gscSummary,
        now,
      );

      expect(decision.shouldRun).toBe(true);
      expect(decision.reason).toContain("Found 3 striking-distance queries");
      expect(decision.plannedObjective).toContain(
        "Optimize striking-distance CTR opportunities",
      );
      expect(decision.trigger).toMatchObject({
        projectId: baseConfig.projectId,
        kind: "striking_distance",
        targetUrl: baseConfig.gscSiteUrl,
        triggeredAt: now.toISOString(),
      });
    });

    it("does not trigger striking_distance if striking_distance mission is not enabled", () => {
      const now = new Date("2026-11-20T12:00:00Z");
      const lastRunAt = new Date("2026-11-20T10:00:00Z"); // 2 hours ago (interval 24h)
      const auditOnlyConfig: ProjectCadenceConfig = {
        ...baseConfig,
        enabledMissions: ["technical_audit"],
      };
      const gscSummary = {
        totalQueries: 50,
        strikingDistanceCount: 5,
      };

      const decision = evaluateProjectSchedule(
        auditOnlyConfig,
        lastRunAt,
        gscSummary,
        now,
      );

      // Cadence has not elapsed and striking_distance is disabled
      expect(decision.shouldRun).toBe(false);
    });

    it("falls back to striking_distance on cadence if technical_audit is not enabled", () => {
      const now = new Date("2026-11-20T12:00:00Z");
      const lastRunAt = new Date("2026-11-18T12:00:00Z"); // 48h ago
      const ctrOnlyConfig: ProjectCadenceConfig = {
        ...baseConfig,
        enabledMissions: ["striking_distance"],
      };

      const decision = evaluateProjectSchedule(
        ctrOnlyConfig,
        lastRunAt,
        undefined,
        now,
      );

      expect(decision.shouldRun).toBe(true);
      expect(decision.trigger?.kind).toBe("striking_distance");
      expect(decision.plannedObjective).toContain(
        "Optimize striking-distance CTR opportunities",
      );
    });

    it("returns shouldRun: false if enabledMissions is empty", () => {
      const emptyConfig: ProjectCadenceConfig = {
        ...baseConfig,
        enabledMissions: [],
      };
      const decision = evaluateProjectSchedule(emptyConfig, null);
      expect(decision.shouldRun).toBe(false);
      expect(decision.reason).toContain("No missions enabled");
    });
  });

  describe("scheduleAutonomousMissions orchestration", () => {
    it("autonomously kicks off striking distance mission and advances through specialist collection", async () => {
      const { store, audit, clock } = harness();
      const deps: AgencyDeps = {
        store,
        audit,
        gsc: mockGscGateway(2),
        now: clock.now,
      };

      const config: ProjectCadenceConfig = {
        projectId: BILLING.projectId!,
        gscSiteUrl: "https://example.com/",
        intervalHours: 24,
        enabledMissions: ["striking_distance"],
      };

      const runs = await scheduleAutonomousMissions(deps, [config]);

      expect(runs).toHaveLength(1);
      const scheduledRun = runs[0];
      expect(scheduledRun.projectId).toBe(BILLING.projectId);
      expect(scheduledRun.status).toBe("running");
      expect(scheduledRun.stage).toBe("quality_review"); // Advanced past initial collection!

      // Specialist task finished
      const tasks = await store.getTasks(scheduledRun.id);
      expect(tasks[0].kind).toBe("striking_distance");
      expect(tasks[0].status).toBe("completed");

      // CTR opportunities recorded as findings
      const findings = await store.getFindings(scheduledRun.id);
      expect(findings.length).toBeGreaterThanOrEqual(2);
      expect(findings[0].kind).toBe("striking_distance_opportunity");
      expect(findings[0].status).toBe("proposed");

      // Autonomous trigger event logged
      const events = await store.getEvents(scheduledRun.id, 20);
      const triggerEvent = events.find(
        (e) => e.type === "autonomous_schedule_triggered",
      );
      expect(triggerEvent).toBeDefined();
      expect(triggerEvent?.message).toContain("striking-distance queries");
    });

    it("autonomously kicks off technical audit mission and initiates crawl", async () => {
      const { store, audit, clock } = harness();
      const deps: AgencyDeps = {
        store,
        audit,
        now: clock.now,
      };

      const config: ProjectCadenceConfig = {
        projectId: BILLING.projectId!,
        gscSiteUrl: "https://example.com/",
        intervalHours: 168, // Weekly
        enabledMissions: ["technical_audit"],
      };

      const runs = await scheduleAutonomousMissions(deps, [config]);

      expect(runs).toHaveLength(1);
      const scheduledRun = runs[0];
      expect(scheduledRun.status).toBe("awaiting_external"); // Initiated and awaiting crawl!
      expect(scheduledRun.stage).toBe("site_audit");

      // Audit specialist was called
      expect(audit.started).toHaveLength(1);
      expect(audit.started[0].startUrl).toBe("https://example.com/");
      expect(audit.started[0].projectId).toBe(BILLING.projectId);

      // Task status updated with provider reference
      const tasks = await store.getTasks(scheduledRun.id);
      expect(tasks[0].kind).toBe("site_audit");
      expect(tasks[0].status).toBe("awaiting_external");
      expect(tasks[0].providerRef).toBe(audit.auditId);
    });

    it("prevents double-scheduling if an active run is already open", async () => {
      const { store, audit, clock } = harness();
      const deps: AgencyDeps = { store, audit, now: clock.now };

      // Pre-seed an open run
      await startRun(deps, {
        projectId: BILLING.projectId!,
        objective: "Existing active run",
        targetUrl: "https://example.com/",
        actorUserId: "user_operator",
        objectiveKind: "site_audit",
      });

      const config: ProjectCadenceConfig = {
        projectId: BILLING.projectId!,
        gscSiteUrl: "https://example.com/",
        intervalHours: 24,
        enabledMissions: ["technical_audit"],
      };

      const runs = await scheduleAutonomousMissions(deps, [config]);

      expect(runs).toHaveLength(0); // Did not schedule a duplicate run
      const storedRuns = await store.listRuns(BILLING.projectId!, 10);
      expect(storedRuns).toHaveLength(1);
    });

    it("evaluates multiple projects and schedules only those meeting triggers", async () => {
      const store = new MemoryStore();
      const audit = new FakeAudit();
      const clock = new Clock();
      const deps: AgencyDeps = {
        store,
        audit,
        gsc: mockGscGateway(2),
        now: clock.now,
      };

      const configs: ProjectCadenceConfig[] = [
        // Project 1: Brand new, initial cadence trigger -> schedules technical audit
        {
          projectId: "proj_new",
          gscSiteUrl: "https://brand-new.com/",
          intervalHours: 24,
          enabledMissions: ["technical_audit"],
        },
        // Project 2: Ran 2 hours ago (interval 24h), no striking distance enabled -> skipped
        {
          projectId: "proj_recent",
          gscSiteUrl: "https://already-ran.com/",
          intervalHours: 24,
          enabledMissions: ["technical_audit"],
        },
        // Project 3: Ran 1 hour ago, but striking distance enabled with GSC queries -> triggers CTR
        {
          projectId: "proj_ctr",
          gscSiteUrl: "https://ctr-boost.com/",
          intervalHours: 24,
          enabledMissions: ["striking_distance"],
        },
      ];

      // Pre-seed completed runs for proj_recent and proj_ctr
      const twoHoursAgo = new Date(
        clock.now().getTime() - 2 * 3600 * 1000,
      ).toISOString();
      const oneHourAgo = new Date(
        clock.now().getTime() - 1 * 3600 * 1000,
      ).toISOString();

      await store.createRunWithPlan({
        run: {
          id: "run_recent_1",
          projectId: "proj_recent",
          objective: "Prior audit",
          targetUrl: "https://already-ran.com/",
          status: "completed",
          stage: "done",
          nextActionKind: null,
          nextActionAt: null,
          summaryJson: null,
          lastErrorCode: null,
          lastErrorDetail: null,
          createdByUserId: "user_fixture",
          createdAt: twoHoursAgo,
          updatedAt: twoHoursAgo,
          completedAt: twoHoursAgo,
        },
        tasks: [],
        event: {
          id: "evt_recent",
          runId: "run_recent_1",
          taskId: null,
          type: "run_completed",
          message: "Done",
          dataJson: null,
          createdAt: twoHoursAgo,
        },
      });

      await store.createRunWithPlan({
        run: {
          id: "run_ctr_1",
          projectId: "proj_ctr",
          objective: "Prior ctr",
          targetUrl: "https://ctr-boost.com/",
          status: "completed",
          stage: "done",
          nextActionKind: null,
          nextActionAt: null,
          summaryJson: null,
          lastErrorCode: null,
          lastErrorDetail: null,
          createdByUserId: "user_fixture",
          createdAt: oneHourAgo,
          updatedAt: oneHourAgo,
          completedAt: oneHourAgo,
        },
        tasks: [],
        event: {
          id: "evt_ctr",
          runId: "run_ctr_1",
          taskId: null,
          type: "run_completed",
          message: "Done",
          dataJson: null,
          createdAt: oneHourAgo,
        },
      });

      const scheduled = await scheduleAutonomousMissions(deps, configs);

      // proj_new and proj_ctr should be scheduled, proj_recent should be skipped
      expect(scheduled).toHaveLength(2);

      const scheduledProjectIds = scheduled.map((r) => r.projectId);
      expect(scheduledProjectIds).toContain("proj_new");
      expect(scheduledProjectIds).toContain("proj_ctr");
      expect(scheduledProjectIds).not.toContain("proj_recent");

      const newRun = scheduled.find((r) => r.projectId === "proj_new");
      expect(newRun?.status).toBe("awaiting_external"); // Audit started

      const ctrRun = scheduled.find((r) => r.projectId === "proj_ctr");
      expect(ctrRun?.status).toBe("running"); // CTR completed task seq 1, moved to quality review
      expect(ctrRun?.stage).toBe("quality_review");
    });
  });
});
