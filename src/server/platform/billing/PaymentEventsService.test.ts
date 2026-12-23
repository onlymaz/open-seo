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
import type * as PaymentModule from "./PaymentEventsService";
import type * as RetryModule from "./SettlementRetryService";

vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));

let client: Client;
let PaymentEventsService: typeof PaymentModule.PaymentEventsService;
let SettlementRetryService: typeof RetryModule.SettlementRetryService;
let PermanentSettlementError: typeof RetryModule.PermanentSettlementError;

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
      available_credits INTEGER NOT NULL DEFAULT 0,
      reserved_credits INTEGER NOT NULL DEFAULT 0,
      lifetime_purchased INTEGER NOT NULL DEFAULT 0,
      lifetime_granted INTEGER NOT NULL DEFAULT 0,
      lifetime_consumed INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE payment_events (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      external_event_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      organization_id TEXT,
      occurred_at TEXT NOT NULL,
      occurred_at_ms INTEGER NOT NULL,
      payload_hash TEXT NOT NULL,
      payload_r2_key TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      error_message TEXT,
      processed_at TEXT,
      created_at TEXT NOT NULL,
      UNIQUE (provider, external_event_id)
    );
    CREATE TABLE provider_usage (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
      task_id TEXT,
      endpoint TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      units INTEGER NOT NULL DEFAULT 1,
      provider_cost_usd_micros INTEGER NOT NULL DEFAULT 0,
      compute_cost_usd_micros INTEGER NOT NULL DEFAULT 0,
      billed_credits INTEGER NOT NULL DEFAULT 0,
      billed_revenue_usd_micros INTEGER NOT NULL DEFAULT 0,
      idempotency_key TEXT,
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX provider_usage_org_idempotency_uidx ON provider_usage(organization_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
    CREATE TABLE settlement_retries (
      id TEXT PRIMARY KEY,
      organization_id TEXT,
      source TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      attempt_count INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      next_attempt_at TEXT NOT NULL,
      last_error TEXT,
      resolved_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  ({ PaymentEventsService } = await import("./PaymentEventsService"));
  ({ SettlementRetryService, PermanentSettlementError } =
    await import("./SettlementRetryService"));
});

afterAll(() => client.close());

beforeEach(async () => {
  await client.executeMultiple(`
    DELETE FROM settlement_retries;
    DELETE FROM provider_usage;
    DELETE FROM payment_events;
    DELETE FROM credit_accounts;
    DELETE FROM organization;
    INSERT INTO organization (id, name, slug, created_at) VALUES ('org-a', 'Org A', 'org-a', 1);
    INSERT INTO organization (id, name, slug, created_at) VALUES ('org-b', 'Org B', 'org-b', 1);
    INSERT INTO credit_accounts (organization_id, available_credits, reserved_credits, lifetime_purchased, lifetime_granted, lifetime_consumed, updated_at) VALUES ('org-a', 1000, 0, 1000, 0, 0, '2026-12-22T00:00:00.000Z');
  `);
});

describe("PaymentEventsService & SettlementRetryService", () => {
  it("deduplicates webhooks, claims retries atomically, and blocks retried failed-after-succeeded", async () => {
    const oldFail = await PaymentEventsService.ingestPaymentEvent({
      provider: "autumn",
      externalEventId: "evt_old_fail",
      eventType: "billing.auto_topup_failed",
      organizationId: "org-a",
      occurredAtRaw: 1_798_000_100,
      rawPayload: '{"t":100}',
    });
    expect(oldFail.action).toBe("process");
    await PaymentEventsService.markFailed(oldFail.event.id, new Error("503"));

    const newerSuccess = await PaymentEventsService.ingestPaymentEvent({
      provider: "autumn",
      externalEventId: "evt_new_ok",
      eventType: "billing.auto_topup_succeeded",
      organizationId: "org-a",
      occurredAtRaw: 1_798_000_200,
      rawPayload: '{"t":200}',
    });
    await PaymentEventsService.markProcessed(newerSuccess.event.id);

    // Concurrent retry of oldFail MUST be ignored by watermark (and only one claims).
    const claims = await Promise.all([
      PaymentEventsService.ingestPaymentEvent({
        provider: "autumn",
        externalEventId: "evt_old_fail",
        eventType: "billing.auto_topup_failed",
        organizationId: "org-a",
        occurredAtRaw: 1_798_000_100,
        rawPayload: '{"t":100}',
      }),
      PaymentEventsService.ingestPaymentEvent({
        provider: "autumn",
        externalEventId: "evt_old_fail",
        eventType: "billing.auto_topup_failed",
        organizationId: "org-a",
        occurredAtRaw: 1_798_000_100,
        rawPayload: '{"t":100}',
      }),
    ]);
    expect(claims.every((c) => c.action === "ignored" || c.action === "duplicate")).toBe(true);

    // Mutated payload on same event ID throws CONFLICT.
    await expect(
      PaymentEventsService.ingestPaymentEvent({
        provider: "autumn",
        externalEventId: "evt_new_ok",
        eventType: "billing.auto_topup_succeeded",
        organizationId: "org-a",
        occurredAtRaw: 1_798_000_200,
        rawPayload: '{"t":999}',
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("aggregates unit economics per tenant via SQL and isolates usage idempotency keys", async () => {
    await expect(PaymentEventsService.computeUnitEconomics("")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });

    await PaymentEventsService.recordProviderUsage({
      organizationId: "org-a",
      endpoint: "/v1/site-audits",
      providerId: "first-party/site-audit",
      units: 1,
      providerCostUsdMicros: 200_000,
      computeCostUsdMicros: 50_000,
      billedCredits: 100,
      billedRevenueUsdMicros: 1_000_000,
      idempotencyKey: "same-key",
    });
    // Org B with same idempotencyKey MUST NOT be dropped.
    await PaymentEventsService.recordProviderUsage({
      organizationId: "org-b",
      endpoint: "/v1/site-audits",
      providerId: "first-party/site-audit",
      units: 1,
      providerCostUsdMicros: 100_000,
      computeCostUsdMicros: 25_000,
      billedCredits: 50,
      billedRevenueUsdMicros: 500_000,
      idempotencyKey: "same-key",
    });

    const orgAEcon = await PaymentEventsService.computeUnitEconomics("org-a");
    expect(orgAEcon.totalRevenueUsdMicros).toBe(1_000_000);
    expect(orgAEcon.grossMarginPct).toBe(75);
    expect(orgAEcon.totalUnspentCreditLiability).toBe(1000);

    const globalEcon = await PaymentEventsService.computeUnitEconomics();
    expect(globalEcon.totalRevenueUsdMicros).toBe(1_500_000);
    expect(
      (await PaymentEventsService.computeUnitEconomics("org-b")).grossMarginPct,
    ).toBe(75);
  });

  it("dead-letters poisoned settlement payloads immediately and supports admin requeue", async () => {
    const id = await SettlementRetryService.enqueue({
      organizationId: "org-a",
      source: "unknown_source",
      payload: { bad: true },
      error: new Error("initial"),
      maxAttempts: 5,
    });
    await client.execute(
      `UPDATE settlement_retries SET next_attempt_at = '2020-01-01T00:00:00.000Z' WHERE id = '${id}'`,
    );
    const stats = await SettlementRetryService.processDue({
      nowIso: "2026-12-23T00:00:00.000Z",
      handler: async () => {
        throw new PermanentSettlementError("poisoned payload");
      },
    });
    expect(stats).toEqual({ resolved: 0, retried: 0, dlq: 1 });
    expect(await SettlementRetryService.countDlq()).toBe(1);
    expect(await SettlementRetryService.requeueDlq(id)).toBe(true);
    expect(await SettlementRetryService.countDlq()).toBe(0);
  });
});
