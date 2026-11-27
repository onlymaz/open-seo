/**
 * Unit tests for Autonomous Agency Server Actions.
 *
 * Uses MemoryStore, FakeAudit, and mockGscGateway to ensure isolated, deterministic tests
 * without network or database dependencies.
 */
import { describe, expect, it } from "vitest";
import {
  getAgencyApprovalQueue,
  getAgencyRunStatus,
  submitRunDecision,
  triggerAgencyMission,
} from "./server-actions";
import { Clock, FakeAudit, MemoryStore } from "./agency-test-fixtures";
import type { AgencyDeps, GscGateway } from "./types";

function mockGscGateway(): GscGateway {
  return {
    getPerformance: async () => [
      {
        query: "best seo audit tool",
        page: "https://example.com/audit",
        clicks: 85,
        impressions: 2600,
        ctr: 0.032,
        position: 7.8,
      },
      {
        query: "automated technical seo",
        page: "https://example.com/automation",
        clicks: 42,
        impressions: 1400,
        ctr: 0.03,
        position: 9.2,
      },
      {
        query: "core web vitals test",
        page: "https://example.com/cwv",
        clicks: 20,
        impressions: 900,
        ctr: 0.022,
        position: 12.1,
      },
    ],
  };
}

function createHarness() {
  const store = new MemoryStore();
  const audit = new FakeAudit();
  const clock = new Clock();
  const gsc = mockGscGateway();
  const deps: AgencyDeps = {
    store,
    audit,
    gsc,
    now: clock.now,
  };
  return { store, audit, clock, gsc, deps };
}

describe("Autonomous Agency Server Actions", () => {
  describe("triggerAgencyMission", () => {
    it("starts a striking-distance CTR mission and advances to awaiting_approval", async () => {
      const { deps } = createHarness();

      const result = await triggerAgencyMission(
        {
          projectId: "proj_ctr_1",
          objective:
            "Optimize striking distance CTR opportunities for search queries",
          targetUrl: "https://example.com",
        },
        deps,
      );

      expect(result.runId).toBeDefined();
      expect(result.status).toBe("awaiting_approval");
      expect(result.stage).toBe("human_approval");

      const run = await getAgencyRunStatus(result.runId, deps);
      expect(run).not.toBeNull();
      expect(run?.id).toBe(result.runId);
      expect(run?.status).toBe("awaiting_approval");
      expect(run?.stage).toBe("human_approval");
      expect(run?.summaryJson).not.toBeNull();
    });

    it("starts a site-audit mission and parks at awaiting_external for async crawl", async () => {
      const { deps } = createHarness();

      const result = await triggerAgencyMission(
        {
          projectId: "proj_audit_1",
          objective: "Audit technical SEO issues across site pages",
          targetUrl: "https://example.com",
        },
        deps,
      );

      expect(result.runId).toBeDefined();
      expect(result.status).toBe("awaiting_external");
      expect(result.stage).toBe("site_audit");

      const run = await getAgencyRunStatus(result.runId, deps);
      expect(run?.status).toBe("awaiting_external");
      expect(run?.stage).toBe("site_audit");
    });

    it("attaches existing auditId when supplied in mission params", async () => {
      const { deps } = createHarness();

      const result = await triggerAgencyMission(
        {
          projectId: "proj_attach_1",
          objective: "Analyze crawl results from recent technical audit",
          targetUrl: "https://example.com",
          auditId: "audit_preexisting_456",
        },
        deps,
      );

      expect(result.runId).toBeDefined();
      const tasks = await deps.store.getTasks(result.runId);
      expect(tasks[0].providerRef).toBe("audit_preexisting_456");
      expect(tasks[0].status).toBe("awaiting_external");
    });
  });

  describe("getAgencyApprovalQueue", () => {
    it("returns pending runs awaiting approval with tasks, findings, and summary", async () => {
      const { deps } = createHarness();

      const started = await triggerAgencyMission(
        {
          projectId: "proj_queue_test",
          objective: "Optimize striking distance CTR for ranking terms",
          targetUrl: "https://example.com",
        },
        deps,
      );
      expect(started.status).toBe("awaiting_approval");

      const queue = await getAgencyApprovalQueue("proj_queue_test", deps);
      expect(queue.length).toBe(1);

      const item = queue[0];
      expect(item.run.id).toBe(started.runId);
      expect(item.run.status).toBe("awaiting_approval");
      expect(item.tasks.length).toBe(3);
      expect(item.findings.length).toBeGreaterThan(0);
      expect(item.summary).toBeDefined();
      expect(typeof item.summary).toBe("object");
      expect(item.summary).toHaveProperty("verdict");
    });

    it("returns empty queue when no runs are awaiting approval", async () => {
      const { deps } = createHarness();

      const queue = await getAgencyApprovalQueue("proj_empty", deps);
      expect(queue).toEqual([]);
    });
  });

  describe("submitRunDecision", () => {
    it("approves a run, transitions state to completed, and clears it from queue", async () => {
      const { deps } = createHarness();

      const mission = await triggerAgencyMission(
        {
          projectId: "proj_decision_approve",
          objective: "Optimize striking distance CTR queries",
          targetUrl: "https://example.com",
        },
        deps,
      );
      expect(mission.status).toBe("awaiting_approval");

      const decision = await submitRunDecision(
        {
          runId: mission.runId,
          decision: "approve",
          reviewer: "lead_seo_reviewer",
          feedback: "Approved - title tag suggestions are well targeted",
        },
        deps,
      );

      expect(decision.success).toBe(true);
      expect(decision.newStatus).toBe("completed");

      // Verify run state transition
      const updatedRun = await getAgencyRunStatus(mission.runId, deps);
      expect(updatedRun?.status).toBe("completed");
      expect(updatedRun?.stage).toBe("approved");
      expect(updatedRun?.completedAt).not.toBeNull();

      // Verify run is no longer in approval queue
      const queueAfter = await getAgencyApprovalQueue(
        "proj_decision_approve",
        deps,
      );
      expect(queueAfter.length).toBe(0);
    });

    it("rejects a run, transitions state to completed (rejected stage), and logs feedback", async () => {
      const { deps } = createHarness();

      const mission = await triggerAgencyMission(
        {
          projectId: "proj_decision_reject",
          objective: "Optimize striking distance CTR queries",
          targetUrl: "https://example.com",
        },
        deps,
      );
      expect(mission.status).toBe("awaiting_approval");

      const decision = await submitRunDecision(
        {
          runId: mission.runId,
          decision: "reject",
          reviewer: "qa_reviewer",
          feedback: "Recommendations do not match our current editorial voice",
        },
        deps,
      );

      expect(decision.success).toBe(true);
      expect(decision.newStatus).toBe("completed");

      const updatedRun = await getAgencyRunStatus(mission.runId, deps);
      expect(updatedRun?.status).toBe("completed");
      expect(updatedRun?.stage).toBe("rejected");

      const events = await deps.store.getEvents(mission.runId, 10);
      const rejectionEvent = events.find((e) => e.type === "approval_rejected");
      expect(rejectionEvent).toBeDefined();
      expect(rejectionEvent?.message).toContain("editorial voice");
    });

    it("throws NOT_FOUND when attempting to decide a non-existent run", async () => {
      const { deps } = createHarness();

      await expect(
        submitRunDecision(
          {
            runId: "non_existent_run_id",
            decision: "approve",
            reviewer: "reviewer_1",
          },
          deps,
        ),
      ).rejects.toThrow("not found");
    });

    it("throws VALIDATION_ERROR when attempting to decide a run not awaiting approval", async () => {
      const { deps } = createHarness();

      const mission = await triggerAgencyMission(
        {
          projectId: "proj_not_awaiting",
          objective: "Audit technical crawl health",
          targetUrl: "https://example.com",
        },
        deps,
      );
      expect(mission.status).toBe("awaiting_external");

      await expect(
        submitRunDecision(
          {
            runId: mission.runId,
            decision: "approve",
            reviewer: "reviewer_1",
          },
          deps,
        ),
      ).rejects.toThrow("only a run awaiting approval can be decided");
    });
  });

  describe("getAgencyRunStatus", () => {
    it("returns null for a non-existent runId", async () => {
      const { deps } = createHarness();
      const status = await getAgencyRunStatus("unknown_id", deps);
      expect(status).toBeNull();
    });
  });
});
