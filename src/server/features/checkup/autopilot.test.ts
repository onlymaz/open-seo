/** MOCKED: in-memory schedules and a fake audit starter. No database. */
import { describe, expect, it } from "vitest";
import {
  nextCheckAfter,
  runDueCheckups,
  type AutopilotDeps,
  type CheckupSchedule,
} from "./autopilot";

const NOW = new Date("2026-11-19T12:00:00.000Z");

function schedule(overrides: Partial<CheckupSchedule> = {}): CheckupSchedule {
  return {
    projectId: "p1",
    intervalDays: 7,
    nextCheckAt: "2026-11-19T11:00:00.000Z",
    lastAuditId: null,
    lastErrorCode: null,
    enabledByUserId: "u1",
    enabledByEmail: "owner@example.com",
    ...overrides,
  };
}

function harness(rows: CheckupSchedule[], options: { failStart?: Error } = {}) {
  const store = new Map(rows.map((row) => [row.projectId, { ...row }]));
  const started: Array<{ projectId: string; startUrl: string }> = [];
  const deps: AutopilotDeps = {
    now: () => NOW,
    listDue: async (nowIso, limit) =>
      [...store.values()]
        .filter((row) => row.nextCheckAt <= nowIso)
        .slice(0, limit)
        .map((row) => ({ ...row })),
    claim: async (projectId, observed, next) => {
      const row = store.get(projectId);
      if (!row || row.nextCheckAt !== observed) return false;
      row.nextCheckAt = next;
      return true;
    },
    recordResult: async (projectId, result) => {
      const row = store.get(projectId)!;
      if (result.auditId) row.lastAuditId = result.auditId;
      row.lastErrorCode = result.errorCode;
    },
    siteFor: async (projectId) =>
      projectId === "no-site"
        ? null
        : { domain: "example.com", organizationId: "o1" },
    startCheck: async (input) => {
      if (options.failStart) throw options.failStart;
      started.push({ projectId: input.projectId, startUrl: input.startUrl });
      return { auditId: `audit_${input.projectId}` };
    },
  };
  return { deps, store, started };
}

describe("check-up autopilot (mocked)", () => {
  it("starts a check for a due schedule and moves it a week ahead", async () => {
    const h = harness([schedule()]);
    const outcomes = await runDueCheckups(h.deps);
    expect(outcomes).toEqual([
      { projectId: "p1", result: "started", auditId: "audit_p1" },
    ]);
    expect(h.started).toEqual([
      { projectId: "p1", startUrl: "https://example.com" },
    ]);
    expect(h.store.get("p1")?.nextCheckAt).toBe("2026-11-26T12:00:00.000Z");
    expect(h.store.get("p1")?.lastAuditId).toBe("audit_p1");
  });

  it("leaves schedules that aren't due alone", async () => {
    const h = harness([schedule({ nextCheckAt: "2026-11-20T00:00:00.000Z" })]);
    expect(await runDueCheckups(h.deps)).toEqual([]);
    expect(h.started).toEqual([]);
  });

  it("does not start twice when two ticks overlap", async () => {
    const h = harness([schedule()]);
    const [first, second] = await Promise.all([
      runDueCheckups(h.deps),
      runDueCheckups(h.deps),
    ]);
    const all = [...first, ...second];
    expect(all.filter((o) => o.result === "started")).toHaveLength(1);
    expect(h.started).toHaveLength(1);
  });

  it("records a failed start and waits a full week instead of retrying", async () => {
    const h = harness([schedule()], {
      failStart: Object.assign(new Error("busy"), {
        code: "AUDIT_ALREADY_RUNNING",
      }),
    });
    const outcomes = await runDueCheckups(h.deps);
    expect(outcomes).toEqual([
      { projectId: "p1", result: "failed", errorCode: "AUDIT_ALREADY_RUNNING" },
    ]);
    expect(h.store.get("p1")?.lastErrorCode).toBe("AUDIT_ALREADY_RUNNING");
    expect(h.store.get("p1")?.nextCheckAt).toBe("2026-11-26T12:00:00.000Z");
    expect(await runDueCheckups(h.deps)).toEqual([]);
  });

  it("skips a project with no website and says why", async () => {
    const h = harness([schedule({ projectId: "no-site" })]);
    const outcomes = await runDueCheckups(h.deps);
    expect(outcomes[0]).toMatchObject({ result: "skipped", reason: "no_site" });
    expect(h.store.get("no-site")?.lastErrorCode).toBe("NO_WEBSITE");
  });

  it("respects the batch limit", async () => {
    const h = harness([
      schedule({ projectId: "a" }),
      schedule({ projectId: "b" }),
      schedule({ projectId: "c" }),
    ]);
    expect(await runDueCheckups(h.deps, { limit: 2 })).toHaveLength(2);
  });

  it("never schedules less than a day ahead", () => {
    expect(nextCheckAfter(NOW, 0)).toBe("2026-11-20T12:00:00.000Z");
  });
});
