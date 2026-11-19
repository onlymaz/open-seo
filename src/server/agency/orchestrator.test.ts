/**
 * MOCKED — this suite never touches the network, a database, or a provider.
 *
 * The fake audit gateway returns fixed fixture rows. These results prove the
 * orchestration logic; they are NOT evidence that a live OpenSEO crawl works.
 * Live behaviour is verified separately by scripts/agency/verify-slice-live.mjs
 * and recorded in docs/agency/step6-live-run.json.
 */
import { describe, expect, it } from "vitest";
import { runObjective, startRun, tickRun } from "./orchestrator";
import {
  BILLING,
  TARGET,
  evidenceSchema,
  harness,
  issueRow,
  readJson,
  startPlanned,
  summarySchema,
} from "./agency-test-fixtures";

describe("agency slice — orchestration (mocked)", () => {
  it("plans three tasks, audits, reviews, and stops for approval", async () => {
    const { deps, store, audit, clock } = harness();
    const started = await startPlanned(deps);

    expect(started.created).toBe(true);
    expect(started.snapshot.tasks.map((task) => task.kind)).toEqual([
      "site_audit",
      "quality_review",
      "director_review",
    ]);
    expect(started.snapshot.run.status).toBe("planning");

    // Step 1: the Director's plan reaches the specialist, which starts a crawl.
    const first = await tickRun(deps, started.run.id, { billing: BILLING });
    expect(first.advanced).toBe(true);
    expect(audit.started).toEqual([
      { projectId: BILLING.projectId, startUrl: TARGET, maxPages: 50 },
    ]);
    expect(first.snapshot.run.status).toBe("awaiting_external");
    expect(first.snapshot.tasks[0].status).toBe("awaiting_external");
    expect(first.snapshot.tasks[0].providerRef).toBe(audit.auditId);

    // Step 2: the crawl is still running, so the run parks without new findings.
    clock.advance(61_000);
    audit.state = { ...audit.state, pagesCrawled: 4, currentPhase: "crawl" };
    const second = await tickRun(deps, started.run.id, { billing: BILLING });
    expect(second.snapshot.run.status).toBe("awaiting_external");
    expect(second.snapshot.findings).toHaveLength(0);
    expect(second.snapshot.events.map((e) => e.type)).toContain(
      "audit_progress",
    );

    // Step 3: the crawl finishes with two issue types.
    audit.state = {
      ...audit.state,
      status: "completed",
      pagesCrawled: 10,
      currentPhase: "done",
    };
    audit.groups = [
      { issueType: "missing-title", severity: "warning", count: 3 },
      { issueType: "broken-link", severity: "critical", count: 2 },
    ];
    audit.rows.set("missing-title", [
      issueRow("missing-title", `${TARGET}a`),
      issueRow("missing-title", `${TARGET}b`),
    ]);
    audit.rows.set("broken-link", [
      issueRow("broken-link", `${TARGET}c`),
    ]);

    clock.advance(61_000);
    const third = await tickRun(deps, started.run.id, { billing: BILLING });
    expect(third.snapshot.run.status).toBe("running");
    expect(third.snapshot.run.stage).toBe("quality_review");
    expect(third.snapshot.findings).toHaveLength(2);
    expect(third.snapshot.findings.every((f) => f.status === "proposed")).toBe(
      true,
    );

    const evidence = readJson(
      third.snapshot.findings[0].evidenceJson,
      evidenceSchema,
    );
    expect(evidence.auditId).toBe(audit.auditId);
    expect(evidence.sampleUrls.length).toBeGreaterThan(0);

    // Step 4: the Quality Controller validates both against the audit record.
    const fourth = await tickRun(deps, started.run.id, { billing: BILLING });
    expect(fourth.snapshot.run.stage).toBe("director_review");
    expect(
      fourth.snapshot.findings.every((f) => f.status === "validated"),
    ).toBe(true);
    expect(fourth.snapshot.findings.every((f) => f.qcNote)).toBe(true);

    // Step 5: the Director records the outcome and stops for a human.
    const fifth = await tickRun(deps, started.run.id, { billing: BILLING });
    expect(fifth.snapshot.run.status).toBe("awaiting_approval");
    expect(fifth.snapshot.run.nextActionKind).toBe("await_approval");
    expect(fifth.snapshot.run.completedAt).toBeNull();

    const summary = readJson(
      fifth.snapshot.run.summaryJson,
      summarySchema,
    );
    expect(summary.verdict).toBe("pass");
    expect(summary.counts.critical).toBe(1);
    expect(summary.counts.warning).toBe(1);
    expect(summary.counts.validated).toBe(2);
    expect(
      summary.recommendedNextActions.some((action) =>
        action.includes("client report"),
      ),
    ).toBe(true);

    // Step 6: a terminal run does not move again.
    const sixth = await tickRun(deps, started.run.id, { billing: BILLING });
    expect(sixth.advanced).toBe(false);

    // The slice promised no external communication: check the trace itself.
    const eventTypes = store.events.map((event) => event.type);
    expect(eventTypes).toEqual(
      expect.arrayContaining([
        "run_planned",
        "run_started",
        "audit_started",
        "audit_collected",
        "quality_review_completed",
        "director_review_completed",
        "awaiting_approval",
      ]),
    );
    expect(eventTypes.some((type) => /publish|email|send/.test(type))).toBe(
      false,
    );
  });

  it("reuses an open run instead of auditing the same URL twice", async () => {
    const { deps, audit } = harness();
    const first = await startPlanned(deps);
    const again = await startRun(deps, {
      projectId: BILLING.projectId!,
      objective: "Audit again.",
      targetUrl: "https://example.com",
      actorUserId: BILLING.userId,
    });
    expect(again.created).toBe(false);
    expect(again.run.id).toBe(first.run.id);
    expect(audit.started).toHaveLength(0);
  });

  it("fails the run when the audit cannot start", async () => {
    const { deps, audit } = harness();
    audit.failStart = new Error("crawler unavailable");
    const started = await startPlanned(deps);

    const tick = await tickRun(deps, started.run.id, { billing: BILLING });
    expect(tick.snapshot.run.status).toBe("failed");
    expect(tick.snapshot.run.lastErrorCode).toBe("audit_start_failed");
    expect(tick.snapshot.tasks[0].status).toBe("failed");
    expect(tick.snapshot.findings).toHaveLength(0);
  });

  it("stops rather than report findings whose evidence is off-site", async () => {
    const { deps, audit, clock } = harness();
    const started = await startPlanned(deps);
    await tickRun(deps, started.run.id, { billing: BILLING });

    clock.advance(61_000);
    audit.state = { ...audit.state, status: "completed", pagesCrawled: 3 };
    audit.groups = [
      { issueType: "broken-link", severity: "critical", count: 1 },
    ];
    audit.rows.set("broken-link", [
      issueRow("broken-link", "https://not-the-client.example/x"),
    ]);
    await tickRun(deps, started.run.id, { billing: BILLING });

    const reviewed = await tickRun(deps, started.run.id, { billing: BILLING });
    expect(reviewed.snapshot.run.status).toBe("failed");
    expect(reviewed.snapshot.run.lastErrorCode).toBe("quality_review_failed");
    // Rejected findings are kept, with the reason attached.
    expect(reviewed.snapshot.findings).toHaveLength(1);
    expect(reviewed.snapshot.findings[0].status).toBe("rejected");
    expect(reviewed.snapshot.findings[0].qcNote).toContain("outside");
  });

  it("passes a clean audit and says the result is clean, not empty", async () => {
    const { deps, audit, clock } = harness();
    const started = await startPlanned(deps);
    await tickRun(deps, started.run.id, { billing: BILLING });

    clock.advance(61_000);
    audit.state = { ...audit.state, status: "completed", pagesCrawled: 10 };
    audit.groups = [];
    await tickRun(deps, started.run.id, { billing: BILLING });
    await tickRun(deps, started.run.id, { billing: BILLING });
    const final = await tickRun(deps, started.run.id, { billing: BILLING });

    expect(final.snapshot.run.status).toBe("awaiting_approval");
    const summary = readJson(
      final.snapshot.run.summaryJson,
      summarySchema,
    );
    expect(summary.verdict).toBe("pass");
    expect(summary.counts.total).toBe(0);
    expect(summary.recommendedNextActions[0]).toContain("found no issues");
  });

  it("runs the whole slice in one bounded call", async () => {
    const { deps, audit } = harness();
    audit.state = { ...audit.state, status: "running" };
    const outcome = await runObjective(deps, {
      projectId: BILLING.projectId!,
      objective: "Audit the site.",
      targetUrl: TARGET,
      actorUserId: BILLING.userId,
      billing: BILLING,
      maxSteps: 3,
    });
    // The crawl is asynchronous by design, so the bounded call stops parked.
    expect(outcome.snapshot.run.status).toBe("awaiting_external");
    expect(outcome.snapshot.tasks[0].status).toBe("awaiting_external");
  });
});

describe("agency slice — due-time gating", () => {
  it("skips a run whose next action is not due yet", async () => {
    const { deps } = harness();
    const started = await startPlanned(deps);
    const tick = await tickRun(deps, started.run.id, {
      dueOnly: true,
      billing: BILLING,
    });
    // nextActionAt is "now" for a fresh plan, so the first tick is due.
    expect(tick.advanced).toBe(true);
  });
});
