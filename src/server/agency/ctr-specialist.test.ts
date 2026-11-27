import { describe, expect, it } from "vitest";
import {
  parseJsonAs,
  runSummaryShape,
  strikingDistanceEvidenceShape,
} from "./agency-test-schemas";
import {
  generateOptimizedDescription,
  generateOptimizedTitle,
  runStrikingDistanceTask,
} from "./ctr-specialist";
import { MemoryStore } from "./agency-test-fixtures";
import { reviewFindings } from "./quality";
import { tickRun } from "./orchestrator";
import { startRun } from "./director";
import type {
  AgencyDeps,
  AgencyFinding,
  AgencyRun,
  AgencyTask,
  GscGateway,
} from "./types";

function mockGscGateway(): GscGateway {
  return {
    getPerformance: async () => [
      {
        query: "ai text humanizer",
        page: "https://text-humanize.com/",
        clicks: 120,
        impressions: 4500,
        ctr: 0.026,
        position: 7.2,
      },
      {
        query: "undetectable ai writer free",
        page: "https://text-humanize.com/ai-detector",
        clicks: 45,
        impressions: 2100,
        ctr: 0.021,
        position: 9.4,
      },
      {
        query: "bypass turnitin ai",
        page: "https://text-humanize.com/how-it-works",
        clicks: 10,
        impressions: 850,
        ctr: 0.011,
        position: 14.1,
      },
      // Should be excluded (position 1.2 is already top 3)
      {
        query: "text humanize",
        page: "https://text-humanize.com/",
        clicks: 800,
        impressions: 1200,
        ctr: 0.66,
        position: 1.2,
      },
      // Should be excluded (position 45 is too low)
      {
        query: "random query far away",
        page: "https://text-humanize.com/",
        clicks: 0,
        impressions: 200,
        ctr: 0,
        position: 45.0,
      },
      // Should be excluded (low impressions)
      {
        query: "tiny volume query",
        page: "https://text-humanize.com/",
        clicks: 1,
        impressions: 10,
        ctr: 0.1,
        position: 6.0,
      },
    ],
  };
}

function mockDeps(nowDate = new Date("2026-11-19T12:00:00Z")): AgencyDeps {
  return {
    store: new MemoryStore(),
    audit: {
      resolveLimitTier: async () => "self_hosted",
      start: async () => ({ auditId: "aud_test" }),
      status: async () => ({
        id: "aud_test",
        startUrl: "https://text-humanize.com/",
        status: "completed",
        pagesCrawled: 10,
        pagesTotal: 10,
        currentPhase: null,
        errorCode: null,
      }),
      issueGroups: async () => [],
      issues: async () => [],
    },
    gsc: mockGscGateway(),
    now: () => nowDate,
  };
}

describe("Striking-Distance CTR Specialist", () => {
  describe("Copywriting Generators", () => {
    it("generates optimized title tags compliant with Google length bounds", () => {
      const title = generateOptimizedTitle("ai text humanizer");
      expect(title.length).toBeLessThanOrEqual(60);
      expect(title).toContain("Ai Text Humanizer");
      expect(title).toContain("Text Humanize");
    });

    it("generates persuasive meta descriptions compliant with 155-char limit", () => {
      const desc = generateOptimizedDescription("ai text humanizer");
      expect(desc.length).toBeLessThanOrEqual(155);
      expect(desc).toContain("ai text humanizer");
      expect(desc).toContain("try it now");
    });
  });

  describe("runStrikingDistanceTask", () => {
    it("discovers striking distance opportunities and stores findings", async () => {
      const deps = mockDeps();
      const run: AgencyRun = {
        id: "run_ctr_1",
        projectId: "proj_1",
        objective: "Boost CTR on striking distance queries",
        targetUrl: "https://text-humanize.com/",
        status: "running",
        stage: "striking_distance",
        nextActionKind: "striking_distance",
        nextActionAt: deps.now().toISOString(),
        summaryJson: null,
        lastErrorCode: null,
        lastErrorDetail: null,
        createdByUserId: "usr_1",
        createdAt: deps.now().toISOString(),
        updatedAt: deps.now().toISOString(),
        completedAt: null,
      };

      const task: AgencyTask = {
        id: "task_ctr_1",
        runId: run.id,
        seq: 1,
        kind: "striking_distance",
        status: "pending",
        inputJson: JSON.stringify({
          targetUrl: "https://text-humanize.com/",
          minPosition: 4,
          maxPosition: 20,
          minImpressions: 50,
        }),
        outputJson: null,
        providerRef: null,
        attempt: 0,
        errorCode: null,
        startedAt: null,
        finishedAt: null,
        createdAt: deps.now().toISOString(),
      };

      await deps.store.createRunWithPlan({
        run,
        tasks: [task],
        event: {
          id: "evt_1",
          runId: run.id,
          taskId: null,
          type: "run_planned",
          message: "Planned",
          dataJson: null,
          createdAt: deps.now().toISOString(),
        },
      });

      await runStrikingDistanceTask(deps, {
        run,
        task,
        billing: {
          organizationId: "org_1",
          userId: "usr_1",
          userEmail: "test@example.com",
        },
      });

      const updatedTask = (await deps.store.getTasks(run.id))[0];
      expect(updatedTask.status).toBe("completed");

      const findings = await deps.store.getFindings(run.id);
      expect(findings.length).toBe(3); // 3 matching queries in pos 4-20 with >= 50 impressions

      const topFinding = findings[0];
      expect(topFinding.kind).toBe("striking_distance_opportunity");
      expect(topFinding.title).toContain("ai text humanizer");

      const evidence = parseJsonAs(
        strikingDistanceEvidenceShape,
        topFinding.evidenceJson,
      );
      expect(evidence.source).toBe("gsc");
      expect(evidence.query).toBe("ai text humanizer");
      expect(evidence.position).toBe(7.2);
      expect(evidence.impressions).toBe(4500);
      expect(evidence.estimatedMonthlyGain).toBeGreaterThan(0);
      expect(evidence.suggestedTitle.length).toBeLessThanOrEqual(60);
      expect(evidence.suggestedDescription.length).toBeLessThanOrEqual(155);
    });

    it("fails cleanly when GSC is not configured in deps", async () => {
      const deps = mockDeps();
      delete deps.gsc;

      const run: AgencyRun = {
        id: "run_ctr_nogsc",
        projectId: "proj_1",
        objective: "CTR",
        targetUrl: "https://text-humanize.com/",
        status: "running",
        stage: "striking_distance",
        nextActionKind: "striking_distance",
        nextActionAt: deps.now().toISOString(),
        summaryJson: null,
        lastErrorCode: null,
        lastErrorDetail: null,
        createdByUserId: "usr_1",
        createdAt: deps.now().toISOString(),
        updatedAt: deps.now().toISOString(),
        completedAt: null,
      };

      const task: AgencyTask = {
        id: "task_ctr_nogsc",
        runId: run.id,
        seq: 1,
        kind: "striking_distance",
        status: "pending",
        inputJson: JSON.stringify({ targetUrl: "https://text-humanize.com/" }),
        outputJson: null,
        providerRef: null,
        attempt: 0,
        errorCode: null,
        startedAt: null,
        finishedAt: null,
        createdAt: deps.now().toISOString(),
      };

      await deps.store.createRunWithPlan({
        run,
        tasks: [task],
        event: {
          id: "evt_nogsc",
          runId: run.id,
          taskId: null,
          type: "run_planned",
          message: "Planned",
          dataJson: null,
          createdAt: deps.now().toISOString(),
        },
      });

      await runStrikingDistanceTask(deps, {
        run,
        task,
        billing: {
          organizationId: "org_1",
          userId: "usr_1",
          userEmail: "test@example.com",
        },
      });

      const updatedTask = (await deps.store.getTasks(run.id))[0];
      expect(updatedTask.status).toBe("failed");
      expect(updatedTask.errorCode).toBe("gsc_not_configured");
    });
  });

  describe("Quality Controller on Striking Distance", () => {
    it("validates compliant striking-distance recommendations", () => {
      const finding: AgencyFinding = {
        id: "fnd_valid_1",
        runId: "run_1",
        taskId: "task_1",
        kind: "striking_distance_opportunity",
        severity: "info",
        title: "Optimize CTR for ai text humanizer",
        detail: "Pos 7.2",
        evidenceJson: JSON.stringify({
          source: "gsc",
          query: "ai text humanizer",
          page: "https://text-humanize.com/",
          position: 7.2,
          impressions: 4500,
          clicks: 120,
          currentCtr: 0.026,
          targetCtr: 0.065,
          estimatedMonthlyGain: 175,
          suggestedTitle:
            "AI Text Humanizer — Free Online Tool | Text Humanize",
          suggestedDescription:
            "Transform text into natural, human-grade writing with undetectable quality. Fast, free, and easy to use — try it now!",
          collectedAt: new Date().toISOString(),
        }),
        status: "proposed",
        qcNote: null,
        createdAt: new Date().toISOString(),
      };

      const result = reviewFindings({
        findings: [finding],
        targetUrl: "https://text-humanize.com/",
        auditId: null,
        auditStatus: "unknown",
      });

      expect(result.verdict).toBe("pass");
      expect(result.counts.validated).toBe(1);
      expect(result.counts.rejected).toBe(0);
      expect(result.decisions[0].status).toBe("validated");
    });

    it("rejects recommendations that exceed title length bounds", () => {
      const finding: AgencyFinding = {
        id: "fnd_toolong",
        runId: "run_1",
        taskId: "task_1",
        kind: "striking_distance_opportunity",
        severity: "info",
        title: "Optimize CTR for test",
        detail: "Pos 7.2",
        evidenceJson: JSON.stringify({
          source: "gsc",
          query: "ai text humanizer",
          page: "https://text-humanize.com/",
          position: 7.2,
          impressions: 4500,
          clicks: 120,
          currentCtr: 0.026,
          targetCtr: 0.065,
          estimatedMonthlyGain: 175,
          suggestedTitle:
            "This is an excessively long title tag that will definitely get truncated by Google search engine results pages and is completely invalid",
          suggestedDescription: "A valid description.",
          collectedAt: new Date().toISOString(),
        }),
        status: "proposed",
        qcNote: null,
        createdAt: new Date().toISOString(),
      };

      const result = reviewFindings({
        findings: [finding],
        targetUrl: "https://text-humanize.com/",
        auditId: null,
        auditStatus: "unknown",
      });

      expect(result.counts.rejected).toBe(1);
      expect(result.decisions[0].status).toBe("rejected");
      expect(result.decisions[0].note).toContain("exceeds 65 characters");
    });
  });

  describe("End-to-End Orchestrator Pipeline", () => {
    it("plans and advances striking-distance mission from GSC to awaiting_approval", async () => {
      const deps = mockDeps();
      const { run } = await startRun(deps, {
        projectId: "proj_text_humanize",
        objective:
          "Boost CTR on striking-distance queries for text-humanize.com",
        targetUrl: "https://text-humanize.com/",
        actorUserId: "user_owner",
        objectiveKind: "striking_distance",
      });

      expect(run.status).toBe("planning");
      expect(run.nextActionKind).toBe("striking_distance");

      // Tick 1: Striking distance specialist runs
      const tick1 = await tickRun(deps, run.id);
      expect(tick1.advanced).toBe(true);
      expect(tick1.snapshot.run.stage).toBe("quality_review");
      expect(tick1.snapshot.findings.length).toBe(3);

      // Tick 2: Quality Controller reviews findings
      const tick2 = await tickRun(deps, run.id);
      expect(tick2.advanced).toBe(true);
      expect(tick2.snapshot.run.stage).toBe("director_review");

      // Tick 3: Director reviews validated findings & creates proposal
      const tick3 = await tickRun(deps, run.id);
      expect(tick3.advanced).toBe(true);
      expect(tick3.snapshot.run.status).toBe("awaiting_approval");
      expect(tick3.snapshot.run.summaryJson).not.toBeNull();

      const summary = parseJsonAs(
        runSummaryShape,
        tick3.snapshot.run.summaryJson!,
      );
      expect(summary.verdict).toBe("pass");
      expect(summary.counts.validated).toBe(3);
      expect(summary.topFindings.length).toBeGreaterThanOrEqual(1);
    });
  });
});
