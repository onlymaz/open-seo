import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
} from "drizzle-orm/pg-core";
import { apikey, organization } from "./better-auth-schema";

// Postgres mirror of src/db/platform.schema.ts (guarded by schema-parity.test.ts).
const isoNow = sql`to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export const auditLogs = pgTable(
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
    createdAt: text("created_at").notNull().default(isoNow),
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

export const apiKeyScopes = pgTable(
  "api_key_scopes",
  {
    apiKeyId: text("api_key_id")
      .notNull()
      .references(() => apikey.id, { onDelete: "cascade" }),
    scope: text("scope").notNull(),
    createdAt: text("created_at").notNull().default(isoNow),
  },
  (table) => [
    primaryKey({ columns: [table.apiKeyId, table.scope] }),
    index("api_key_scopes_key_idx").on(table.apiKeyId),
  ],
);

export const tenantPolicies = pgTable("tenant_policies", {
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
  allowSharedAgencyKey: boolean("allow_shared_agency_key")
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
  updatedAt: text("updated_at").notNull().default(isoNow),
});

export const tenantMonthlyUsage = pgTable(
  "tenant_monthly_usage",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    month: text("month").notNull(),
    usedCalls: integer("used_calls").notNull().default(0),
    lastCallAt: text("last_call_at"),
    updatedAt: text("updated_at").notNull().default(isoNow),
  },
  (table) => [primaryKey({ columns: [table.organizationId, table.month] })],
);

export const rateLimitBuckets = pgTable(
  "rate_limit_buckets",
  {
    bucketKey: text("bucket_key").notNull(),
    windowStartMs: bigint("window_start_ms", { mode: "number" }).notNull(),
    count: integer("count").notNull().default(0),
    expiresAtMs: bigint("expires_at_ms", { mode: "number" }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.bucketKey, table.windowStartMs] }),
    index("rate_limit_buckets_expires_idx").on(table.expiresAtMs),
  ],
);
