import { sql } from "drizzle-orm";
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { organization } from "./better-auth-schema";

// Unified async task table for public /v1/* operations (idempotent, metered,
// and decoupled from underlying Workflow or provider implementation details).
export const tasks = sqliteTable(
  "tasks",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    projectId: text("project_id"),
    product: text("product").notNull(),
    inputSchemaVersion: text("input_schema_version").notNull().default("1.0"),
    status: text("status", {
      enum: [
        "queued",
        "validating",
        "running",
        "succeeded",
        "partially_succeeded",
        "failed",
        "cancelled",
      ],
    })
      .notNull()
      .default("queued"),
    idempotencyKey: text("idempotency_key"),
    inputJson: text("input_json").notNull().default("{}"),
    retryCount: integer("retry_count").notNull().default(0),
    maxRetries: integer("max_retries").notNull().default(3),
    costEstimateCredits: integer("cost_estimate_credits").notNull().default(0),
    actualCostCredits: integer("actual_cost_credits").notNull().default(0),
    providerId: text("provider_id"),
    providerCostUsdMicros: integer("provider_cost_usd_micros")
      .notNull()
      .default(0),
    resultReference: text("result_reference"),
    datasetId: text("dataset_id"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
    startedAt: text("started_at"),
    completedAt: text("completed_at"),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    uniqueIndex("tasks_org_idempotency_uidx")
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} is not null`),
    index("tasks_org_created_idx").on(table.organizationId, table.createdAt),
    index("tasks_status_updated_idx").on(table.status, table.updatedAt),
  ],
);

// Append-only lifecycle state transition log for every public task.
export const taskEvents = sqliteTable(
  "task_events",
  {
    id: text("id").primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    fromStatus: text("from_status"),
    toStatus: text("to_status").notNull(),
    reason: text("reason"),
    actor: text("actor").notNull().default("system"),
    metadataJson: text("metadata_json").notNull().default("{}"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    index("task_events_task_created_idx").on(table.taskId, table.createdAt),
  ],
);

// Per-attempt execution telemetry (latency, HTTP status, provider cost).
export const taskAttempts = sqliteTable(
  "task_attempts",
  {
    id: text("id").primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    attemptNo: integer("attempt_no").notNull(),
    providerId: text("provider_id").notNull(),
    httpStatus: integer("http_status"),
    errorCode: text("error_code"),
    latencyMs: integer("latency_ms"),
    providerCostUsdMicros: integer("provider_cost_usd_micros")
      .notNull()
      .default(0),
    startedAt: text("started_at").notNull(),
    endedAt: text("ended_at"),
  },
  (table) => [
    uniqueIndex("task_attempts_task_no_uidx").on(table.taskId, table.attemptNo),
  ],
);

// Provenance metadata describing origin, license class, freshness, and raw R2
// payload pointer for every normalized dataset exposed by the platform.
export const datasets = sqliteTable(
  "datasets",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id"),
    sourceId: text("source_id").notNull(),
    collectionMethod: text("collection_method").notNull(),
    observedAt: text("observed_at").notNull(),
    retrievedAt: text("retrieved_at").notNull(),
    geography: text("geography"),
    language: text("language"),
    freshnessTtlSeconds: integer("freshness_ttl_seconds")
      .notNull()
      .default(86400),
    confidence: text("confidence").notNull().default("high"),
    licenseClass: text("license_class").notNull(),
    retentionPolicy: text("retention_policy").notNull().default("standard_90d"),
    transformationVersion: text("transformation_version").notNull(),
    rawR2Key: text("raw_r2_key"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    index("datasets_source_observed_idx").on(table.sourceId, table.observedAt),
    index("datasets_org_created_idx").on(table.organizationId, table.createdAt),
  ],
);

// Outbound webhook subscriptions with encrypted HMAC secrets and overlap rotation.
export const webhookEndpoints = sqliteTable(
  "webhook_endpoints",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    description: text("description").notNull().default(""),
    eventsJson: text("events_json").notNull().default("[]"),
    secretCiphertext: text("secret_ciphertext").notNull(),
    previousSecretCiphertext: text("previous_secret_ciphertext"),
    previousSecretExpiresAt: text("previous_secret_expires_at"),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [index("webhook_endpoints_org_idx").on(table.organizationId)],
);

// Outbound webhook delivery queue with bounded exponential retries and DLQ flag.
export const webhookDeliveries = sqliteTable(
  "webhook_deliveries",
  {
    id: text("id").primaryKey(),
    endpointId: text("endpoint_id")
      .notNull()
      .references(() => webhookEndpoints.id, { onDelete: "cascade" }),
    organizationId: text("organization_id").notNull(),
    eventType: text("event_type").notNull(),
    payloadJson: text("payload_json").notNull(),
    status: text("status", {
      enum: ["pending", "delivered", "failed", "dlq"],
    })
      .notNull()
      .default("pending"),
    attemptCount: integer("attempt_count").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    nextAttemptAt: text("next_attempt_at").notNull(),
    lastHttpStatus: integer("last_http_status"),
    lastError: text("last_error"),
    deliveredAt: text("delivered_at"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    index("webhook_deliveries_due_idx").on(table.status, table.nextAttemptAt),
    index("webhook_deliveries_org_created_idx").on(
      table.organizationId,
      table.createdAt,
    ),
    index("webhook_deliveries_endpoint_idx").on(
      table.endpointId,
      table.createdAt,
    ),
  ],
);
