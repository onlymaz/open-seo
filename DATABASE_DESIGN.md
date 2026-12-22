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

### Phase 1 — Governance, API Access & Tenant Policies

- `audit_logs`: `id`, `organization_id`, `actor_user_id`, `actor_api_key_id`, `action`, `resource_type`, `resource_id`, `metadata_json`, `request_id`, `ip_hash`, `created_at` (indexed on `(organization_id, created_at)`, `(action, created_at)`)
- `api_key_scopes`: `api_key_id`, `scope` (composite PK; separates fine-grained REST scopes from `apikey`)
- `tenant_policies`: replaces KV `portal:workspace:*:v1` (`organization_id`, `plan_id`, `status`, `monthly_quota`, `allow_shared_key`, `byo_key_ciphertext`, `byo_key_id`, `byo_key_hint`, `updated_at`)

### Phase 2 — Unified Tasks, Provenance & Webhooks

- `tasks`: `id`, `organization_id`, `product`, `input_schema_version`, `status`, `idempotency_key`, `retry_count`, `cost_estimate_credits`, `actual_cost_credits`, `provider_cost_usd`, `result_reference`, `error_code`, `created_at`, `started_at`, `completed_at` (unique `(organization_id, idempotency_key)`)
- `task_events`: append-only state transitions (`task_id`, `from_status`, `to_status`, `reason`, `actor`, `created_at`)
- `task_attempts`: per-attempt provider/worker execution log (`task_id`, `attempt_no`, `provider_id`, `http_status`, `error_code`, `latency_ms`, `provider_cost_usd`, `started_at`, `ended_at`)
- `datasets` (provenance metadata linked to results/observations): `id`, `source_id`, `collection_method`, `observed_at`, `retrieved_at`, `geography`, `language`, `freshness_ttl_seconds`, `confidence`, `license_class`, `retention_policy`, `transformation_version`, `raw_r2_key`
- `webhook_endpoints` & `webhook_deliveries`: outbound signed webhooks, delivery status, retry count, DLQ flag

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
