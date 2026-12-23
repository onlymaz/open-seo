import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type * as LedgerModule from "./CreditLedgerService";
import type * as ReservationModule from "./CreditReservationService";

vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));

let client: Client;
let CreditLedgerService: typeof LedgerModule.CreditLedgerService;
let CreditReservationService: typeof ReservationModule.CreditReservationService;

beforeAll(async () => {
  client = createClient({ url: "file::memory:" });
  const testDb = drizzle(client);
  vi.doMock("@/db", () => ({ db: testDb }));
  vi.doMock("@/db/d1/client", () => ({ d1Db: testDb }));
  vi.doMock("@/db/pg/client", () => ({ pgDb: null }));

  await client.executeMultiple(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE organization (id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE credit_accounts (
      organization_id TEXT PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
      available_credits INTEGER NOT NULL DEFAULT 0 CHECK (available_credits >= 0),
      reserved_credits INTEGER NOT NULL DEFAULT 0 CHECK (reserved_credits >= 0),
      lifetime_purchased INTEGER NOT NULL DEFAULT 0,
      lifetime_granted INTEGER NOT NULL DEFAULT 0,
      lifetime_consumed INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE credit_ledger (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      amount_credits INTEGER NOT NULL,
      available_delta INTEGER NOT NULL,
      reserved_delta INTEGER NOT NULL,
      reference_type TEXT,
      reference_id TEXT,
      idempotency_key TEXT NOT NULL,
      actor TEXT NOT NULL DEFAULT 'system',
      reason TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX credit_ledger_org_idempotency_uidx ON credit_ledger(organization_id, idempotency_key);
    CREATE TABLE credit_reservations (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
      task_id TEXT,
      reserved_credits INTEGER NOT NULL CHECK (reserved_credits >= 0),
      captured_credits INTEGER NOT NULL DEFAULT 0 CHECK (captured_credits >= 0),
      released_credits INTEGER NOT NULL DEFAULT 0 CHECK (released_credits >= 0),
      status TEXT NOT NULL DEFAULT 'open',
      idempotency_key TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      CHECK (captured_credits + released_credits <= reserved_credits)
    );
    CREATE UNIQUE INDEX credit_reservations_org_idempotency_uidx ON credit_reservations(organization_id, idempotency_key);
    CREATE TABLE payment_events (
      id TEXT PRIMARY KEY, provider TEXT NOT NULL, external_event_id TEXT NOT NULL,
      event_type TEXT NOT NULL, organization_id TEXT, occurred_at TEXT NOT NULL,
      occurred_at_ms INTEGER NOT NULL, payload_hash TEXT NOT NULL, payload_r2_key TEXT,
      status TEXT NOT NULL DEFAULT 'pending', error_message TEXT, processed_at TEXT,
      created_at TEXT NOT NULL, UNIQUE (provider, external_event_id)
    );
    CREATE TABLE refunds (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
      payment_event_id TEXT REFERENCES payment_events(id) ON DELETE SET NULL,
      amount_credits INTEGER NOT NULL,
      applied_credits INTEGER NOT NULL,
      unrecovered_credits INTEGER NOT NULL DEFAULT 0,
      amount_cents INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'EUR',
      direction TEXT NOT NULL,
      reason TEXT NOT NULL,
      actor TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX refunds_org_idempotency_uidx ON refunds(organization_id, idempotency_key);
  `);

  ({ CreditLedgerService } = await import("./CreditLedgerService"));
  ({ CreditReservationService } = await import("./CreditReservationService"));
});

afterAll(() => client.close());

beforeEach(async () => {
  await client.executeMultiple(`
    DELETE FROM refunds;
    DELETE FROM credit_reservations;
    DELETE FROM credit_ledger;
    DELETE FROM credit_accounts;
    DELETE FROM organization;
    INSERT INTO organization (id, name, slug, created_at) VALUES ('org-a', 'Org A', 'org-a', 1);
    INSERT INTO organization (id, name, slug, created_at) VALUES ('org-b', 'Org B', 'org-b', 1);
  `);
});

describe("CreditLedgerService & CreditReservationService", () => {
  it("isolates tenant idempotency keys and reconciles purchases, grants, expiry, and adjustments", async () => {
    const p1 = await CreditLedgerService.recordCredits({
      organizationId: "org-a",
      eventType: "CREDIT_PURCHASED",
      amountCredits: 1000,
      idempotencyKey: "pay:1",
    });
    expect(p1.replayed).toBe(false);
    // Same idempotency key in org-b MUST succeed independently.
    const pb = await CreditLedgerService.recordCredits({
      organizationId: "org-b",
      eventType: "CREDIT_PURCHASED",
      amountCredits: 250,
      idempotencyKey: "pay:1",
    });
    expect(pb.replayed).toBe(false);
    expect(
      (
        await CreditLedgerService.recordCredits({
          organizationId: "org-a",
          eventType: "CREDIT_PURCHASED",
          amountCredits: 1000,
          idempotencyKey: "pay:1",
        })
      ).replayed,
    ).toBe(true);

    await expect(
      CreditLedgerService.recordCredits({
        organizationId: "org-a",
        eventType: "CREDIT_PURCHASED",
        amountCredits: 500,
        idempotencyKey: "pay:1",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    await CreditLedgerService.recordCredits({
      organizationId: "org-a",
      eventType: "CREDIT_GRANTED",
      amountCredits: 200,
      idempotencyKey: "grant:1",
    });
    await CreditLedgerService.recordCredits({
      organizationId: "org-a",
      eventType: "CREDIT_EXPIRED",
      amountCredits: 150,
      idempotencyKey: "exp:1",
    });
    await CreditLedgerService.recordCredits({
      organizationId: "org-a",
      eventType: "MANUAL_ADJUSTMENT",
      amountCredits: -50,
      idempotencyKey: "adj:1",
      actor: "admin:u1",
    });
    await expect(
      CreditLedgerService.recordCredits({
        organizationId: "org-a",
        eventType: "CREDIT_EXPIRED",
        amountCredits: 5000,
        idempotencyKey: "exp:big",
      }),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_CREDITS" });

    const balA = await CreditLedgerService.getBalance("org-a");
    expect(balA.availableCredits).toBe(1000);
    expect(balA.reconciled).toBe(true);
    expect(
      (await CreditLedgerService.getBalance("org-b")).availableCredits,
    ).toBe(250);
  });

  it("handles reserve 100 -> capture 40 -> release 60, rejects mismatches, and guards settle-vs-release races", async () => {
    await CreditLedgerService.recordCredits({
      organizationId: "org-a",
      eventType: "CREDIT_PURCHASED",
      amountCredits: 200,
      idempotencyKey: "seed:1",
    });
    const { reservation } = await CreditReservationService.reserveCredits({
      organizationId: "org-a",
      amountCredits: 100,
      idempotencyKey: "tsk:1",
      taskId: "tsk_1",
    });
    await expect(
      CreditReservationService.reserveCredits({
        organizationId: "org-a",
        amountCredits: 10,
        idempotencyKey: "ttl:huge",
        ttlMs: 1e20,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(
      CreditReservationService.settleReservation({
        reservationId: reservation.id,
        organizationId: "org-a",
        actualCredits: 120,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(
      CreditReservationService.settleReservation({
        reservationId: reservation.id,
        organizationId: "org-b",
        actualCredits: 10,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Parallel race settle(40) vs release(0): exactly one executes.
    const outcomes = await Promise.allSettled([
      CreditReservationService.settleReservation({
        reservationId: reservation.id,
        organizationId: "org-a",
        actualCredits: 40,
      }),
      CreditReservationService.releaseReservation({
        reservationId: reservation.id,
        organizationId: "org-a",
      }),
    ]);
    expect(outcomes.some((o) => o.status === "fulfilled")).toBe(true);
    const bal = await CreditLedgerService.getBalance("org-a");
    expect(bal.reservedCredits).toBe(0);
    expect(bal.reconciled).toBe(true);
    expect(bal.availableCredits + bal.lifetimeConsumed).toBe(200);

    // Explicit partial capture + mismatched replay rejection.
    const { reservation: r2 } = await CreditReservationService.reserveCredits({
      organizationId: "org-a",
      amountCredits: 100,
      idempotencyKey: "tsk:2",
    });
    const before = await CreditLedgerService.getBalance("org-a");
    await CreditReservationService.settleReservation({
      reservationId: r2.id,
      organizationId: "org-a",
      actualCredits: 40,
    });
    expect(
      (await CreditLedgerService.getBalance("org-a")).availableCredits,
    ).toBe(before.availableCredits + 60);
    await expect(
      CreditReservationService.settleReservation({
        reservationId: r2.id,
        organizationId: "org-a",
        actualCredits: 0,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("blocks concurrent overspend and sweeps expired reservations", async () => {
    await CreditLedgerService.recordCredits({
      organizationId: "org-a",
      eventType: "CREDIT_PURCHASED",
      amountCredits: 100,
      idempotencyKey: "seed:race",
    });
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, idx) =>
        CreditReservationService.reserveCredits({
          organizationId: "org-a",
          amountCredits: 40,
          idempotencyKey: `race:${idx}`,
        }),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(8);
    expect(
      (await CreditLedgerService.getBalance("org-a")).availableCredits,
    ).toBe(20);

    await client.execute(
      "UPDATE credit_reservations SET expires_at = '2020-01-01T00:00:00.000Z'",
    );
    expect(
      await CreditReservationService.expireDueReservations(
        "2026-12-23T00:00:00.000Z",
      ),
    ).toBe(2);
    const after = await CreditLedgerService.getBalance("org-a");
    expect(after.availableCredits).toBe(100);
    expect(after.reconciled).toBe(true);
  });

  it("isolates refund keys per tenant and handles concurrent clawback shortfalls", async () => {
    await CreditLedgerService.recordCredits({
      organizationId: "org-a",
      eventType: "CREDIT_PURCHASED",
      amountCredits: 50,
      idempotencyKey: "seed:ref",
    });
    await CreditLedgerService.recordCredits({
      organizationId: "org-b",
      eventType: "CREDIT_PURCHASED",
      amountCredits: 50,
      idempotencyKey: "seed:ref",
    });

    const retA = await CreditLedgerService.recordRefund({
      organizationId: "org-a",
      amountCredits: 20,
      direction: "credit_return",
      reason: "Failed API task refund",
      actor: "system",
      idempotencyKey: "shared-ref-key",
    });
    const retB = await CreditLedgerService.recordRefund({
      organizationId: "org-b",
      amountCredits: 10,
      direction: "credit_return",
      reason: "Org B independent refund",
      actor: "system",
      idempotencyKey: "shared-ref-key",
    });
    expect(retA.refund.organizationId).toBe("org-a");
    expect(retB.refund.organizationId).toBe("org-b");
    expect(retB.replayed).toBe(false);

    await expect(
      CreditLedgerService.recordRefund({
        organizationId: "org-a",
        amountCredits: 99,
        direction: "credit_return",
        reason: "Conflicting amount",
        actor: "system",
        idempotencyKey: "shared-ref-key",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    const [c1, c2] = await Promise.all([
      CreditLedgerService.recordRefund({
        organizationId: "org-a",
        amountCredits: 50,
        amountCents: 500,
        direction: "payment_clawback",
        reason: "Chargeback 1",
        actor: "stripe",
        idempotencyKey: "cb:1",
      }),
      CreditLedgerService.recordRefund({
        organizationId: "org-a",
        amountCredits: 50,
        amountCents: 500,
        direction: "payment_clawback",
        reason: "Chargeback 2",
        actor: "stripe",
        idempotencyKey: "cb:2",
      }),
    ]);
    expect(c1.refund.appliedCredits + c2.refund.appliedCredits).toBe(70);
    expect(c1.refund.unrecoveredCredits + c2.refund.unrecoveredCredits).toBe(
      30,
    );
    expect(
      (await CreditLedgerService.getBalance("org-a")).availableCredits,
    ).toBe(0);
  });
});
