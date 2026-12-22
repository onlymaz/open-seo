import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import { apikey, organization } from "./better-auth-schema";

// Append-only governance log for auth, API key, org, billing, admin, and export
// events. Intentionally avoids a cascading FK on organization_id so compliance
// records outlive tenant deletion.
export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id"),
    actorUserId: text("actor_user_id"),
    actorApiKeyId: text("actor_api_key_id"),
    action: text("action").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id"),
    metadataJson: text("metadata_json").notNull().default("{}"),
    requestId: text("request_id"),
    ipHash: text("ip_hash"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    index("audit_logs_org_created_idx").on(
      table.organizationId,
      table.createdAt,
    ),
    index("audit_logs_action_created_idx").on(table.action, table.createdAt),
    index("audit_logs_actor_api_key_idx").on(table.actorApiKeyId),
  ],
);

// Fine-grained scopes attached to Better Auth API keys. Legacy keys with zero
// rows are only permitted for legacy /mcp access; REST /v1/* fails closed.
export const apiKeyScopes = sqliteTable(
  "api_key_scopes",
  {
    apiKeyId: text("api_key_id")
      .notNull()
      .references(() => apikey.id, { onDelete: "cascade" }),
    scope: text("scope").notNull(),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    primaryKey({ columns: [table.apiKeyId, table.scope] }),
    index("api_key_scopes_key_idx").on(table.apiKeyId),
  ],
);

// Relational tenant plan policy & BYO encrypted key metadata (replaces KV
// portal:workspace:*:v1 for atomic governance and key rotation tracking).
export const tenantPolicies = sqliteTable("tenant_policies", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  clientName: text("client_name"),
  clientEmail: text("client_email"),
  planId: text("plan_id"),
  planName: text("plan_name").notNull().default("Agency Plan"),
  pricePerUserEur: integer("price_per_user_eur").notNull().default(0),
  status: text("status", {
    enum: ["active", "trial", "past_due", "paused"],
  })
    .notNull()
    .default("active"),
  monthlyQuota: integer("monthly_quota"),
  allowSharedAgencyKey: integer("allow_shared_agency_key", {
    mode: "boolean",
  })
    .notNull()
    .default(true),
  paymentLinkUrl: text("payment_link_url").notNull().default(""),
  notes: text("notes").notNull().default(""),
  pendingUpgradePlanId: text("pending_upgrade_plan_id"),
  pendingUpgradePlanName: text("pending_upgrade_plan_name"),
  pendingUpgradeRequestedAt: text("pending_upgrade_requested_at"),
  encryptedDataforseoKey: text("encrypted_dataforseo_key"),
  dataforseoKeyId: text("dataforseo_key_id"),
  dataforseoKeyHint: text("dataforseo_key_hint"),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(current_timestamp)`),
});

// Atomic monthly request quota counter per organization (eliminates KV
// read-modify-write races).
export const tenantMonthlyUsage = sqliteTable(
  "tenant_monthly_usage",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    month: text("month").notNull(),
    usedCalls: integer("used_calls").notNull().default(0),
    lastCallAt: text("last_call_at"),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [primaryKey({ columns: [table.organizationId, table.month] })],
);

// Persistent SQL-backed fixed-window rate limiter shared across all auth modes
// and backends (used when edge RateLimit bindings are absent or for /v1/*).
export const rateLimitBuckets = sqliteTable(
  "rate_limit_buckets",
  {
    bucketKey: text("bucket_key").notNull(),
    windowStartMs: integer("window_start_ms").notNull(),
    count: integer("count").notNull().default(0),
    expiresAtMs: integer("expires_at_ms").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.bucketKey, table.windowStartMs] }),
    index("rate_limit_buckets_expires_idx").on(table.expiresAtMs),
  ],
);
