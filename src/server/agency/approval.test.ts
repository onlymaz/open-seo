/**
 * MOCKED: the human-decision step, against the in-memory store.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { decideRun } from "./approval";
import {
  BILLING,
  harness,
  readJson,
  runToApproval,
  startPlanned,
} from "./agency-test-fixtures";

describe("agency slice — human decision (mocked)", () => {
  it("approves a waiting run, records who decided, and executes nothing", async () => {
    const h = harness();
    const runId = await runToApproval(h);
    const startedAudits = h.audit.started.length;

    const decided = await decideRun(h.deps, {
      projectId: BILLING.projectId!,
      runId,
      decision: "approve",
      actorUserId: "user_reviewer",
    });

    expect(decided.snapshot.run.status).toBe("completed");
    expect(decided.snapshot.run.stage).toBe("approved");
    expect(decided.snapshot.run.nextActionKind).toBeNull();
    expect(decided.snapshot.run.completedAt).not.toBeNull();
    const event = decided.snapshot.events.at(-1);
    expect(event?.type).toBe("approval_granted");
    expect(readJson(event?.dataJson ?? null, z.looseObject({}))).toMatchObject({
      decision: "approve",
      decidedBy: "user_reviewer",
    });
    // Approval accepts findings; it never starts more work.
    expect(h.audit.started.length).toBe(startedAudits);
  });

  it("frees the target so a new run audits the site again", async () => {
    const h = harness();
    const runId = await runToApproval(h);

    const blocked = await startPlanned(h.deps);
    expect(blocked.created).toBe(false);
    expect(blocked.run.id).toBe(runId);

    await decideRun(h.deps, {
      projectId: BILLING.projectId!,
      runId,
      decision: "approve",
      actorUserId: BILLING.userId,
    });
    const fresh = await startPlanned(h.deps);
    expect(fresh.created).toBe(true);
    expect(fresh.run.id).not.toBe(runId);
  });

  it("requires a note to reject, then records it", async () => {
    const h = harness();
    const runId = await runToApproval(h);
    const base = {
      projectId: BILLING.projectId!,
      runId,
      decision: "reject" as const,
      actorUserId: BILLING.userId,
    };

    await expect(decideRun(h.deps, { ...base, note: "   " })).rejects.toThrow(
      "needs a note",
    );
    expect((await h.store.getRun(runId))?.status).toBe("awaiting_approval");

    const decided = await decideRun(h.deps, {
      ...base,
      note: "Staging site, not production.",
    });
    expect(decided.snapshot.run.stage).toBe("rejected");
    const event = decided.snapshot.events.at(-1);
    expect(event?.type).toBe("approval_rejected");
    expect(event?.message).toContain("Staging site, not production.");
  });

  it("refuses to decide twice, or a run that is not waiting", async () => {
    const h = harness();
    const runId = await runToApproval(h);
    const input = {
      projectId: BILLING.projectId!,
      runId,
      decision: "approve" as const,
      actorUserId: BILLING.userId,
    };
    await decideRun(h.deps, input);
    await expect(decideRun(h.deps, input)).rejects.toThrow(
      "only a run awaiting approval",
    );

    const other = harness();
    const parked = await startPlanned(other.deps);
    await expect(
      decideRun(other.deps, { ...input, runId: parked.run.id }),
    ).rejects.toThrow("only a run awaiting approval");
  });

  it("lets only one of two simultaneous decisions win", async () => {
    const h = harness();
    const runId = await runToApproval(h);
    const outcomes = await Promise.allSettled([
      decideRun(h.deps, {
        projectId: BILLING.projectId!,
        runId,
        decision: "approve",
        actorUserId: "user_a",
      }),
      decideRun(h.deps, {
        projectId: BILLING.projectId!,
        runId,
        decision: "reject",
        note: "No.",
        actorUserId: "user_b",
      }),
    ]);
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    const decisions = h.store.events.filter((e) =>
      e.type.startsWith("approval_"),
    );
    expect(decisions).toHaveLength(1);
  });

  it("hides runs from other projects", async () => {
    const h = harness();
    const runId = await runToApproval(h);
    await expect(
      decideRun(h.deps, {
        projectId: "proj_other",
        runId,
        decision: "approve",
        actorUserId: BILLING.userId,
      }),
    ).rejects.toThrow("not found");
    expect((await h.store.getRun(runId))?.status).toBe("awaiting_approval");
  });
});
