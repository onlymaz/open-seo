# Database Design (`DATABASE_DESIGN.md`)

**Date:** 2026-12-22  
**Engine:** Drizzle ORM (`0.45.2`) — dual-dialect SQLite/D1 (default) and Postgres/Hyperdrive (opt-in), guarded by `src/db/schema-parity.test.ts` (including `stripe-projects.schema.ts` as of Gate A).

## 1. Current Schema Inventory (65 Exported Tables)

| Domain                   | Tables (`src/db/schema.ts`)                                                                                                                                                                                  | Dialect Migrations                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| Identity & tenancy       | `user`, `session`, `account`, `apikey`, `verification`, `organization`, `member`, `invitation`, `guestAccounts`, `userOnboardingAnswers`, `userSignupCampaigns`, `accountDeletionRequests`                   | SQLite `0000`–`0075` (76 files); PG `0000`–`0053` (54 files) |
| Projects & context       | `projects`, `projectContextSections`, `projectCompetitors`, `projectKeyPages`, `projectResearchLog`, `organizationActivationState`, `projectActivationState`, `dashboardStepDismissals`, `dataRefreshClaims` | Included above                                               |
| Keywords & rank tracking | `savedKeywords`, `savedKeywordTags`, `savedKeywordTagAssignments`, `keywordMetrics`, `rankTrackingConfigs`, `rankTrackingKeywords`, `rankCheckRuns`, `rankSnapshots`                                         | Included above                                               |
| Site audits              | `audits`, `auditPages`, `auditIssues`, `auditLighthouseResults`, `crawlerCredentials`                                                                                                                        | Included above                                               |
| Backlinks                | `backlinkSnapshots` (plus free store currently in R2 JSON blob — planned for relational replacement)                                                                                                         | Included above                                               |
| Local SEO                | `localRankTrackers`, `localRankChecks`, `localRankKeywords`, `localRankScans`, `localRankPoints`, `localRankBusinesses`, `localRankResults`                                                                  | Included above                                               |
| AI Visibility & SAM      | `aiTrackers`, `aiPrompts`, `aiRuns`, `aiObservations`, `aiSources`, `aiMatches`, `samSessions`                                                                                                               | Included above                                               |
| Google & Stripe Projects | `gscConnections`, `ga4Connections`, `stripeProjectsGrants`, `stripeProjectsResources`                                                                                                                        | Included above                                               |
| Reports & Agency         | `reports`, `reportTemplates`, `agencyRuns`, `agencyTasks`, `agencyFindings`, `agencyEvents`, `checkupSchedules`                                                                                              | Included above                                               |
| Billing & Telemetry      | `billingCustomerStatus`, `billingTrialRedemptions`, `telemetryState`                                                                                                                                         | Included above                                               |
| Unused / Legacy          | `wordpressConnections`, `wordpressChanges` (zero callers in `src/`; pending deprecation decision)                                                                                                            | Included above                                               |

**Known architectural gaps in current storage:**

- `workspaceVault.ts` stores tenant plan policies, encrypted BYO DataForSEO keys, plans, branding, and monthly usage counters in **Cloudflare KV** instead of relational tables.
- Hosted billing lacks a local append-only ledger (`billingCustomerStatus.customerJson` is a mutable snapshot from Autumn).
- Free backlinks store rows as one R2 JSON array per `(organizationId, domain)` with read-modify-write races and a 10-year TTL.

## 2. Target Additions (Phases 1–5)

Every new hand-authored table must be added in **both** `src/db/*.schema.ts` and `src/db/pg/*.schema.ts` with matching migrations, foreign keys, uniqueness constraints, and indexes, and pass `schema-parity.test.ts`.

### Phase 1 — Governance, API Access & Tenant Policies (Implemented)

Added in `src/db/platform.schema.ts` and `src/db/pg/platform.schema.ts` (`drizzle/sqlite/0076_bored_felicia_hardy.sql`, `drizzle/pg/0054_naive_misty_knight.sql`; 70 tables total, `schema-parity.test.ts` 359/359):

- `audit_logs`: `id`, `organization_id` (no cascading FK so compliance records outlive tenant deletion), `actor_user_id`, `actor_api_key_id`, `action`, `resource_type`, `resource_id`, `metadata_json`, `request_id`, `ip_hash`, `created_at` (indexed on `(organization_id, created_at)`, `(action, created_at)`, `actor_api_key_id`)
- `api_key_scopes`: `api_key_id` (FK -> `apikey.id` cascade), `scope`, `created_at` (composite PK; empty explicit revocations persist sentinel `__explicit_empty__` so clearing scopes never reverts to legacy `mcp:access`)
- `tenant_policies`: relational tenant plan policy & BYO encrypted key metadata (`organization_id`, `plan_id`, `status` incl. `past_due`, `monthly_quota`, `allow_shared_agency_key`, `encrypted_dataforseo_key`, `dataforseo_key_id`, `dataforseo_key_hint`, `updated_at`)
- `tenant_monthly_usage`: atomic monthly counter (`organization_id`, `month` composite PK, `used_calls`, `last_call_at`, `updated_at`) eliminating KV read-modify-write races
- `rate_limit_buckets`: persistent SQL-backed fixed-window rate limiter (`bucket_key`, `window_start_ms` composite PK, `count`, `expires_at_ms` indexed; purged daily in `src/server.ts`)

### Phase 2 — Unified Tasks, Provenance & Webhooks (Implemented)

Added in `src/db/tasks.schema.ts` and `src/db/pg/tasks.schema.ts` (`drizzle/sqlite/0077_silky_domino.sql`, `drizzle/pg/0055_nostalgic_king_cobra.sql`; 76 tables total, `schema-parity.test.ts` 389/389):

- `tasks`: `id`, `organization_id`, `project_id`, `product`, `input_schema_version`, `status`, `idempotency_key`, `input_json`, `retry_count`, `max_retries`, `cost_estimate_credits`, `actual_cost_credits`, `provider_id`, `provider_cost_usd_micros`, `result_reference`, `dataset_id`, `error_code`, `error_message`, `created_at`, `started_at`, `completed_at`, `updated_at` (partial unique `(organization_id, idempotency_key)`)
- `task_events`: append-only state transitions (`task_id`, `from_status`, `to_status`, `reason`, `actor`, `metadata_json`, `created_at`)
- `task_attempts`: per-attempt provider/worker telemetry (`task_id`, `attempt_no`, `provider_id`, `http_status`, `error_code`, `latency_ms`, `provider_cost_usd_micros`, `started_at`, `ended_at`)
- `datasets` (provenance metadata): `id`, `organization_id`, `source_id`, `collection_method`, `observed_at`, `retrieved_at`, `geography`, `language`, `freshness_ttl_seconds`, `confidence`, `license_class`, `retention_policy`, `transformation_version`, `raw_r2_key`, `created_at`
- `webhook_endpoints` & `webhook_deliveries`: encrypted HMAC secrets with 24h overlap rotation, atomic claim leases, exponential backoff + jitter retries, and DLQ status

### Phase 4 — Ledger-First Billing & Unit Economics

- `credit_accounts`: derived/materialized cache keyed by `organization_id` (never sole source of truth)
- `credit_ledger`: append-only immutable entries (`id`, `organization_id`, `event_type`, `amount_credits`, `currency_or_unit`, `reference_type`, `reference_id`, `idempotency_key`, `actor`, `reason`, `created_at`). Event types: `CREDIT_PURCHASED`, `CREDIT_GRANTED`, `CREDIT_RESERVED`, `CREDIT_CAPTURED`, `CREDIT_RELEASED`, `CREDIT_REFUNDED`, `CREDIT_EXPIRED`, `MANUAL_ADJUSTMENT`. Unique `idempotency_key`.
- `credit_reservations`: tracks open holds (`id`, `organization_id`, `task_id`, `reserved_credits`, `captured_credits`, `released_credits`, `status`, `expires_at`)
- `payment_events`: deduped webhook inbox (`provider`, `external_event_id`, `event_type`, `occurred_at`, `payload_r2_key`, `processed_at`, `status`)
- `refunds` & `provider_usage`: cost-vs-revenue reconciliation per endpoint, plan, cohort, and provider

### Phase 5 — Independent Datasets

- Relational `backlink_domains`, `backlink_edges`, `backlink_observations` (replacing R2 JSON array blobs), `serp_observations`, `rank_observations` with explicit `(query, market, language, location, device, search_engine, observed_at, result_depth)` dimensions.

## 3. Data Governance & Migrations

- Separate raw vendor payloads (R2 with lifecycle retention policies) from normalized/derived relational records.
- Never run unreviewed destructive production migrations; test both SQLite/D1 and Postgres upgrade + rollback paths before release.
- Honor GDPR deletion cascades and document backup retention + tested restore objectives (RPO/RTO) prior to Gate G.
