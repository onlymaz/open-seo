/**
 * End-to-End Agency Pipeline Integration Test.
 *
 * Validates the complete autonomous human-like SEO agent lifecycle:
 * 1. Autonomous striking-distance CTR mission triggering (perception).
 * 2. Multi-step orchestration (perception -> finding generation -> quality check -> director review).
 * 3. Human approval queue inspection (Title & Meta Description constraints, GSC evidence).
 * 4. Human approval transition (`submitRunDecision` / `decideRun`).
 * 5. Automated SSH remediation deployment to target server (`applyMetaTagsViaSsh`):
 *    - Timestamped `.bak` backup creation.
 *    - Deterministic HTML meta tag replacement & entity escaping.
 *    - Post-deployment disk verification & HTTP curl verification.
 * 6. Final state assertion (`completed` status) and complete lifecycle audit trail verification.
 */
import { describe, expect, it, vi } from "vitest";
import {
  parseJsonAs,
  strikingDistanceEvidenceShape,
} from "./agency-test-schemas";
import { Clock, FakeAudit, MemoryStore } from "./agency-test-fixtures";
import {
  applyMetaTagsViaSsh,
  escapeHtmlAttr,
  escapeHtmlText,
  type PageMetaUpdatePayload,
  type SshConnectionConfig,
  type SshExecutor,
} from "./dispatch/ssh-dispatcher";
import { appendEvent } from "./events";
import {
  getAgencyApprovalQueue,
  getAgencyRunStatus,
  submitRunDecision,
  triggerAgencyMission,
} from "./server-actions";
import type { AgencyDeps, GscGateway, GscPerformanceRow } from "./types";

const TARGET_HOST = "82.25.102.131";
const TARGET_PORT = 65002;
const TARGET_USER = "u993876486";
const TARGET_SITE_URL = "https://text-humanize.com/";
const TARGET_FILE_PATH =
  "/home/u993876486/domains/text-humanize.com/public_html/index.html";

const INITIAL_REMOTE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Old Generic Title</title>
  <meta name="description" content="Old unoptimized description text that misses search intent and gets poor CTR.">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body>
  <h1>Transform AI Text to Human Quality</h1>
</body>
</html>`;

function createMockGscGateway(rows: GscPerformanceRow[]): GscGateway {
  return {
    getPerformance: async () => rows,
  };
}

describe("Autonomous Agency Pipeline E2E Lifecycle", () => {
  it("executes the full lifecycle: mission trigger -> finding generation -> human approval -> SSH remediation dispatch", async () => {
    // 0. Environment & Test Harness Setup
    const store = new MemoryStore();
    const audit = new FakeAudit();
    const clock = new Clock(new Date("2026-11-20T10:00:00.000Z"));

    // Mock Search Console data with striking distance queries (positions 4 to 20 with impressions)
    const gscRows: GscPerformanceRow[] = [
      {
        query: "ai text humanizer",
        page: TARGET_SITE_URL,
        clicks: 145,
        impressions: 4200,
        ctr: 0.034,
        position: 6.8, // striking distance!
      },
      {
        query: "humanize ai text free",
        page: `${TARGET_SITE_URL}free-tool`,
        clicks: 65,
        impressions: 1900,
        ctr: 0.034,
        position: 8.2, // striking distance!
      },
    ];

    const deps: AgencyDeps = {
      store,
      audit,
      gsc: createMockGscGateway(gscRows),
      now: clock.now,
    };

    const projectId = "proj_text_humanize_prod";

    // -------------------------------------------------------------------------
    // 1 & 2. Trigger autonomous striking-distance CTR mission and advance ticks
    // -------------------------------------------------------------------------
    const mission = await triggerAgencyMission(
      {
        projectId,
        objective:
          "Optimize striking distance CTR opportunities for search queries",
        targetUrl: TARGET_SITE_URL,
        actorUserId: "agency_autonomous_scheduler",
      },
      deps,
    );

    expect(mission.runId).toBeDefined();
    expect(mission.status).toBe("awaiting_approval");
    expect(mission.stage).toBe("human_approval");

    // Verify task progression in the database store
    const tasks = await store.getTasks(mission.runId);
    expect(tasks).toHaveLength(3);

    // Task 1: striking_distance
    expect(tasks[0].kind).toBe("striking_distance");
    expect(tasks[0].status).toBe("completed");
    expect(tasks[0].outputJson).toContain("ai text humanizer");

    // Task 2: quality_review
    expect(tasks[1].kind).toBe("quality_review");
    expect(tasks[1].status).toBe("completed");

    // Task 3: director_review
    expect(tasks[2].kind).toBe("director_review");
    expect(tasks[2].status).toBe("completed");

    // -------------------------------------------------------------------------
    // 3. Inspect the human approval queue & validate candidate recommendations
    // -------------------------------------------------------------------------
    const queue = await getAgencyApprovalQueue(projectId, deps);
    expect(queue).toHaveLength(1);

    const queueItem = queue[0];
    expect(queueItem.run.id).toBe(mission.runId);
    expect(queueItem.run.status).toBe("awaiting_approval");
    expect(queueItem.findings.length).toBeGreaterThanOrEqual(1);

    // Locate the primary finding for the target URL
    const targetFinding = queueItem.findings.find((f) => {
      const ev = parseJsonAs(strikingDistanceEvidenceShape, f.evidenceJson);
      return ev.page === TARGET_SITE_URL;
    });

    expect(targetFinding).toBeDefined();
    expect(targetFinding!.kind).toBe("striking_distance_opportunity");
    expect(targetFinding!.status).toBe("validated"); // Verified by Quality Controller

    const evidence = parseJsonAs(
      strikingDistanceEvidenceShape,
      targetFinding!.evidenceJson,
    );

    // Verify Title length constraint: 40 - 60 chars
    expect(evidence.suggestedTitle).toBeDefined();
    expect(evidence.suggestedTitle.length).toBeGreaterThanOrEqual(40);
    expect(evidence.suggestedTitle.length).toBeLessThanOrEqual(60);

    // Verify Meta Description length constraint: 120 - 160 chars
    expect(evidence.suggestedDescription).toBeDefined();
    expect(evidence.suggestedDescription.length).toBeGreaterThanOrEqual(120);
    expect(evidence.suggestedDescription.length).toBeLessThanOrEqual(160);

    // Verify Query and Position evidence
    expect(evidence.query).toBe("ai text humanizer");
    expect(evidence.position).toBe(6.8);
    expect(evidence.impressions).toBe(4200);

    // -------------------------------------------------------------------------
    // 4. Human Approval Transition (Human-in-the-Loop)
    // -------------------------------------------------------------------------
    const decisionResult = await submitRunDecision(
      {
        runId: mission.runId,
        decision: "approve",
        reviewer: "senior_seo_strategist@openseo.dev",
        feedback:
          "Approved: High CTR front-loaded title tag and compelling CTA description.",
      },
      deps,
    );

    expect(decisionResult.success).toBe(true);
    expect(decisionResult.newStatus).toBe("completed");

    // Approval queue is now empty for this project
    const updatedQueue = await getAgencyApprovalQueue(projectId, deps);
    expect(updatedQueue).toHaveLength(0);

    // -------------------------------------------------------------------------
    // 5. Automated SSH Remediation Dispatch
    // -------------------------------------------------------------------------
    let remoteFileState = INITIAL_REMOTE_HTML;
    const remoteBackupStore: Record<string, string> = {};

    const mockSshExecutor: SshExecutor = {
      runCommand: vi
        .fn()
        .mockResolvedValue({ stdout: "", stderr: "", exitCode: 0 }),
      fileExists: vi
        .fn()
        .mockImplementation(
          async (_cfg: unknown, p: string) => p === TARGET_FILE_PATH,
        ),
      readFile: vi.fn().mockImplementation(async (_cfg: unknown, p: string) => {
        if (p === TARGET_FILE_PATH) return remoteFileState;
        if (remoteBackupStore[p]) return remoteBackupStore[p];
        throw new Error(`Remote file not found: ${p}`);
      }),
      copyFile: vi
        .fn()
        .mockImplementation(async (_cfg: unknown, src: string, dst: string) => {
          if (src === TARGET_FILE_PATH) {
            remoteBackupStore[dst] = remoteFileState;
          }
        }),
      writeFile: vi
        .fn()
        .mockImplementation(
          async (_cfg: unknown, p: string, content: string) => {
            if (p === TARGET_FILE_PATH) {
              remoteFileState = content;
            }
          },
        ),
    };

    const mockVerifyHttp = vi.fn().mockImplementation(async (url: string) => {
      expect(url).toBe(TARGET_SITE_URL);
      return {
        ok: true,
        status: 200,
        text: async () => remoteFileState,
      };
    });

    const sshConfig: SshConnectionConfig = {
      host: TARGET_HOST,
      port: TARGET_PORT,
      username: TARGET_USER,
      password: "simulated_remote_password",
    };

    const dispatchPayload: PageMetaUpdatePayload = {
      targetUrl: TARGET_SITE_URL,
      pagePath: TARGET_FILE_PATH,
      newTitle: evidence.suggestedTitle,
      newDescription: evidence.suggestedDescription,
      previousTitle: "Old Generic Title",
      previousDescription:
        "Old unoptimized description text that misses search intent and gets poor CTR.",
    };

    const dispatchResult = await applyMetaTagsViaSsh(
      sshConfig,
      dispatchPayload,
      {
        executor: mockSshExecutor,
        verifyHttp: mockVerifyHttp,
        now: clock.now,
      },
    );

    // 5a. Verify successful dispatch result
    expect(dispatchResult.success).toBe(true);
    expect(dispatchResult.verified).toBe(true);
    expect(dispatchResult.deployedAt).toBe(clock.now().toISOString());

    // 5b. Verify backup creation and naming convention
    expect(dispatchResult.backupPath).toBeDefined();
    expect(dispatchResult.backupPath).toMatch(
      /^\/home\/u993876486\/domains\/text-humanize\.com\/public_html\/index\.html\.bak-\d{8}-\d{6}$/,
    );
    expect(remoteBackupStore[dispatchResult.backupPath!]).toBe(
      INITIAL_REMOTE_HTML,
    );

    // 5c. Verify deterministic HTML meta tag update
    const escapedTitle = escapeHtmlText(evidence.suggestedTitle);
    const escapedDesc = escapeHtmlAttr(evidence.suggestedDescription);

    expect(remoteFileState).toContain(`<title>${escapedTitle}</title>`);
    expect(remoteFileState).toContain(
      `<meta name="description" content="${escapedDesc}" />`,
    );
    expect(remoteFileState).not.toContain("Old Generic Title");
    expect(remoteFileState).not.toContain("Old unoptimized description text");
    expect(remoteFileState).toContain('<meta charset="UTF-8">');
    expect(remoteFileState).toContain(
      "<h1>Transform AI Text to Human Quality</h1>",
    );

    // 5d. Verify HTTP verification was executed
    expect(mockVerifyHttp).toHaveBeenCalledTimes(1);

    // -------------------------------------------------------------------------
    // 6. Record Remediation Event & Assert Full Lifecycle Audit Trail
    // -------------------------------------------------------------------------
    await appendEvent(deps, {
      runId: mission.runId,
      type: "remediation_dispatched",
      message: `SSH Remediation successfully deployed to ${TARGET_FILE_PATH}. Backup preserved at ${dispatchResult.backupPath}`,
      data: {
        host: TARGET_HOST,
        port: TARGET_PORT,
        pagePath: TARGET_FILE_PATH,
        backupPath: dispatchResult.backupPath,
        newTitle: evidence.suggestedTitle,
        newDescription: evidence.suggestedDescription,
        verified: dispatchResult.verified,
        deployedAt: dispatchResult.deployedAt,
      },
    });

    // Verify run status
    const finalRun = await getAgencyRunStatus(mission.runId, deps);
    expect(finalRun).not.toBeNull();
    expect(finalRun?.status).toBe("completed");
    expect(finalRun?.stage).toBe("approved");
    expect(finalRun?.completedAt).not.toBeNull();

    // Verify entire audit log sequence
    const allEvents = await store.getEvents(mission.runId, 50);
    const eventTypes = allEvents.map((e) => e.type);

    expect(eventTypes).toContain("run_planned");
    expect(eventTypes).toContain("striking_distance_completed");
    expect(eventTypes).toContain("quality_review_completed");
    expect(eventTypes).toContain("director_review_completed");
    expect(eventTypes).toContain("approval_granted");
    expect(eventTypes).toContain("remediation_dispatched");

    // All events correctly linked to this run
    for (const evt of allEvents) {
      expect(evt.runId).toBe(mission.runId);
      expect(evt.createdAt).toBeDefined();
    }
  });

  it("safely handles human rejection: transitions to completed(rejected) without deploying via SSH", async () => {
    const store = new MemoryStore();
    const audit = new FakeAudit();
    const clock = new Clock(new Date("2026-11-20T11:00:00.000Z"));

    const deps: AgencyDeps = {
      store,
      audit,
      gsc: createMockGscGateway([
        {
          query: "ai rewriter tool",
          page: TARGET_SITE_URL,
          clicks: 50,
          impressions: 1200,
          ctr: 0.041,
          position: 5.5,
        },
      ]),
      now: clock.now,
    };

    const mission = await triggerAgencyMission(
      {
        projectId: "proj_rejection_test",
        objective: "Optimize striking distance CTR for ranking keywords",
        targetUrl: TARGET_SITE_URL,
      },
      deps,
    );

    expect(mission.status).toBe("awaiting_approval");

    const rejection = await submitRunDecision(
      {
        runId: mission.runId,
        decision: "reject",
        reviewer: "brand_compliance_lead@openseo.dev",
        feedback: "Brand guideline mismatch: needs distinct terminology.",
      },
      deps,
    );

    expect(rejection.success).toBe(true);
    expect(rejection.newStatus).toBe("completed");

    const run = await getAgencyRunStatus(mission.runId, deps);
    expect(run?.status).toBe("completed");
    expect(run?.stage).toBe("rejected");

    const events = await store.getEvents(mission.runId, 10);
    const rejectEvent = events.find((e) => e.type === "approval_rejected");
    expect(rejectEvent).toBeDefined();
    expect(rejectEvent?.message).toContain("Brand guideline mismatch");
  });
});
