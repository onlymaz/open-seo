import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { organization } from "./better-auth-schema";

// Materialized credit balance cache per organization. Authoritative balance is
// always derivable from SUM(available_delta) and SUM(reserved_delta) in
// `credit_ledger`. CHECK constraints enforce non-negative invariants atomically
// inside D1/SQLite batches.
export const creditAccounts = sqliteTable(
  "credit_accounts",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    availableCredits: integer("available_credits").notNull().default(0),
    reservedCredits: integer("reserved_credits").notNull().default(0),
    lifetimePurchased: integer("lifetime_purchased").notNull().default(0),
    lifetimeGranted: integer("lifetime_granted").notNull().default(0),
    lifetimeConsumed: integer("lifetime_consumed").notNull().default(0),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    check(
      "credit_accounts_available_nonneg",
      sql`${table.availableCredits} >= 0`,
    ),
    check("credit_accounts_reserved_nonneg", sql`${table.reservedCredits} >= 0`),
  ],
);

// Append-only immutable credit ledger. Every mutation carries a unique
// idempotency key so retries and duplicate webhooks cannot double-apply.
export const creditLedger = sqliteTable(
  "credit_ledger",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    eventType: text("event_type", {
      enum: [
        "CREDIT_PURCHASED",
        "CREDIT_GRANTED",
        "CREDIT_RESERVED",
        "CREDIT_CAPTURED",
        "CREDIT_RELEASED",
        "CREDIT_REFUNDED",
        "CREDIT_EXPIRED",
        "MANUAL_ADJUSTMENT",
      ],
    }).notNull(),
    amountCredits: integer("amount_credits").notNull(),
    availableDelta: integer("available_delta").notNull(),
    reservedDelta: integer("reserved_delta").notNull(),
    referenceType: text("reference_type"),
    referenceId: text("reference_id"),
    idempotencyKey: text("idempotency_key").notNull(),
    actor: text("actor").notNull().default("system"),
    reason: text("reason"),
    metadataJson: text("metadata_json").notNull().default("{}"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    uniqueIndex("credit_ledger_org_idempotency_uidx").on(
      table.organizationId,
      table.idempotencyKey,
    ),
    index("credit_ledger_org_created_idx").on(
      table.organizationId,
      table.createdAt,
    ),
    index("credit_ledger_ref_idx").on(table.referenceType, table.referenceId),
  ],
);

// Pre-authorization holds for asynchronous tasks: reserve -> execute -> capture
// actual -> release unused.
export const creditReservations = sqliteTable(
  "credit_reservations",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    taskId: text("task_id"),
    reservedCredits: integer("reserved_credits").notNull(),
    capturedCredits: integer("captured_credits").notNull().default(0),
    releasedCredits: integer("released_credits").notNull().default(0),
    status: text("status", {
      enum: ["open", "settled", "released", "expired"],
    })
      .notNull()
      .default("open"),
    idempotencyKey: text("idempotency_key").notNull(),
    expiresAt: text("expires_at").notNull(),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    uniqueIndex("credit_reservations_org_idempotency_uidx").on(
      table.organizationId,
      table.idempotencyKey,
    ),
    index("credit_reservations_org_status_idx").on(
      table.organizationId,
      table.status,
    ),
    index("credit_reservations_status_expires_idx").on(
      table.status,
      table.expiresAt,
    ),
    check(
      "credit_reservations_reserved_nonneg",
      sql`${table.reservedCredits} >= 0`,
    ),
    check(
      "credit_reservations_captured_nonneg",
      sql`${table.capturedCredits} >= 0`,
    ),
    check(
      "credit_reservations_released_nonneg",
      sql`${table.releasedCredits} >= 0`,
    ),
    check(
      "credit_reservations_totals_le_reserved",
      sql`${table.capturedCredits} + ${table.releasedCredits} <= ${table.reservedCredits}`,
    ),
  ],
);

// Deduplicated inbound payment webhook inbox with causal ordering watermark.
export const paymentEvents = sqliteTable(
  "payment_events",
  {
    id: text("id").primaryKey(),
    provider: text("provider").notNull(),
    externalEventId: text("external_event_id").notNull(),
    eventType: text("event_type").notNull(),
    organizationId: text("organization_id"),
    occurredAt: text("occurred_at").notNull(),
    occurredAtMs: integer("occurred_at_ms").notNull(),
    payloadHash: text("payload_hash").notNull(),
    payloadR2Key: text("payload_r2_key"),
    status: text("status", {
      enum: ["pending", "processed", "ignored", "failed"],
    })
      .notNull()
      .default("pending"),
    errorMessage: text("error_message"),
    processedAt: text("processed_at"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    uniqueIndex("payment_events_provider_ext_uidx").on(
      table.provider,
      table.externalEventId,
    ),
    index("payment_events_org_type_time_idx").on(
      table.organizationId,
      table.eventType,
      table.occurredAtMs,
    ),
    index("payment_events_status_created_idx").on(
      table.status,
      table.createdAt,
    ),
  ],
);

// Explicit refund and chargeback records linked to ledger adjustments.
export const refunds = sqliteTable(
  "refunds",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    paymentEventId: text("payment_event_id").references(
      () => paymentEvents.id,
      { onDelete: "set null" },
    ),
    amountCredits: integer("amount_credits").notNull(),
    appliedCredits: integer("applied_credits").notNull(),
    unrecoveredCredits: integer("unrecovered_credits").notNull().default(0),
    amountCents: integer("amount_cents").notNull().default(0),
    currency: text("currency").notNull().default("EUR"),
    direction: text("direction", {
      enum: ["credit_return", "payment_clawback"],
    }).notNull(),
    reason: text("reason").notNull(),
    actor: text("actor").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    uniqueIndex("refunds_org_idempotency_uidx").on(
      table.organizationId,
      table.idempotencyKey,
    ),
    index("refunds_org_created_idx").on(table.organizationId, table.createdAt),
  ],
);

// Unit economics telemetry comparing billed revenue vs upstream/compute costs.
export const providerUsage = sqliteTable(
  "provider_usage",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    taskId: text("task_id"),
    endpoint: text("endpoint").notNull(),
    providerId: text("provider_id").notNull(),
    units: integer("units").notNull().default(1),
    providerCostUsdMicros: integer("provider_cost_usd_micros")
      .notNull()
      .default(0),
    computeCostUsdMicros: integer("compute_cost_usd_micros")
      .notNull()
      .default(0),
    billedCredits: integer("billed_credits").notNull().default(0),
    billedRevenueUsdMicros: integer("billed_revenue_usd_micros")
      .notNull()
      .default(0),
    idempotencyKey: text("idempotency_key"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    uniqueIndex("provider_usage_org_idempotency_uidx")
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} is not null`),
    index("provider_usage_org_created_idx").on(
      table.organizationId,
      table.createdAt,
    ),
    index("provider_usage_provider_created_idx").on(
      table.providerId,
      table.createdAt,
    ),
  ],
);

// Durable retry queue for failed post-response credit settlements so dropped
// Autumn/network calls are reconciled instead of silently losing charges.
export const settlementRetries = sqliteTable(
  "settlement_retries",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id"),
    source: text("source").notNull(),
    payloadJson: text("payload_json").notNull(),
    status: text("status", {
      enum: ["pending", "resolved", "dlq"],
    })
      .notNull()
      .default("pending"),
    attemptCount: integer("attempt_count").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    nextAttemptAt: text("next_attempt_at").notNull(),
    lastError: text("last_error"),
    resolvedAt: text("resolved_at"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    index("settlement_retries_due_idx").on(table.status, table.nextAttemptAt),
  ],
);
