# Commercial SaaS Operations Runbook

**Scope:** OpenSEO commercial API (`/v1/*`), dashboard, billing shadow ledger, webhooks, and `open-seo-audit` aux worker.  
**Last updated:** 2026-12-23  
**Schema baseline:** 88 tables (SQLite `0000`–`0078`, Postgres `0000`–`0056`)

> **Important:** Targets below are **engineering SLO targets** to validate under production load. Do not advertise SLAs or compliance certifications (e.g., SOC 2, ISO 27001) until externally verified.

## 1. Engineering SLO Targets

| Service Area | Indicator | Target | Alert Threshold |
| --- | --- | --- | --- |
| Public `/v1/*` API availability | Non-5xx responses / total | 99.9% monthly | > 1% 5xx over 5 min |
| Public `/v1/*` read latency | p95 (`GET /v1/account*`, `/v1/tasks/*`) | < 400 ms | > 1 s over 5 min |
| Site-audit task acceptance | p95 (`POST /v1/site-audits` -> `202`) | < 800 ms | > 2 s over 5 min |
| Webhook delivery latency | First attempt after enqueue | < 5 min (cron cadence) | DLQ > 0 |
| Settlement retry queue | `settlement_retries` status `dlq` | 0 | Any new `dlq` row (PostHog alert) |
| Ledger reconciliation | `credit_accounts` vs `SUM(credit_ledger)` | 100% `reconciled` | Any `drift_detected` |

## 2. Deployment & Rollback Procedure

1. **Pre-deploy checklist:**
   - All CI gates green: `types:check`, `tsconfig.report-widgets.json`, `tests/badseo/tsconfig.json`, `lint`, `knip`, `test:ci` (Linux), `test:standalone:gateway`, `build`, `pnpm audit --prod --audit-level=high`.
   - Backup D1 (`wrangler d1 export`) or Postgres (`pg_dump --format=custom`) before applying migrations.
   - Verify schema migrations are **additive/backward-compatible** before deploying Worker code.
2. **Deploy order:**
   - Apply DB migrations (`d1` / `pg`).
   - Deploy `open-seo-audit` aux worker first if crawler/shared schema changed.
   - Deploy main Worker (`open-seo`).
   - Smoke-test `GET /v1/openapi.json` (`200`, `private, no-store`), `GET /v1/keywords/test` (`403 PERMISSION_DENIED` Gate F), and `/developers` + `/admin` -> `Platform Ops`.
3. **Rollback:**
   - Revert Worker version via Cloudflare dashboard / `wrangler rollback` (never run destructive down-migrations against live customer data).
   - Keep `STORAGE_SECRET_PREVIOUS_KEY` intact until all encrypted secrets are re-wrapped.
   - If a webhook bug causes bad outbound calls, pause affected endpoints (`enabled = false`) and triage `webhook_deliveries`.

## 3. Backup & Restore Drill Checklist (Execute Before Launch)

1. Export production D1 or Postgres snapshot to encrypted object storage (restrict access to ops role).
2. Restore into an isolated staging database (never overwrite production).
3. Verify row counts across critical tables: `organization`, `member`, `apikey`, `api_key_scopes`, `tenant_policies`, `tasks`, `credit_accounts`, `credit_ledger`, `payment_events`, `audit_logs`.
4. Verify `SUM(available_delta)` == `available_credits` and `SUM(reserved_delta)` == `reserved_credits` on `credit_accounts`.
5. Measure actual RTO (time to restore + smoke test) and RPO (snapshot interval) and log the drill result in `TESTING_REPORT.md`.

## 4. Secret & HKDF Vault Key Rotation Runbook

`workspaceVault.ts` encrypts tenant BYO keys and webhook HMAC secrets with HKDF-SHA256 AES-256-GCM (`v2:<keyId>:<salt>:<iv>:<cipher>`) and AAD binding.

1. Generate a new 32+ byte random key (`openssl rand -base64 36`) and choose a new alphanumeric key ID (e.g., `k2027-01`).
2. Set `STORAGE_SECRET_PREVIOUS_KEY` to the current `STORAGE_SECRET_KEY`, and `STORAGE_SECRET_PREVIOUS_KEY_ID` to the current `STORAGE_SECRET_KEY_ID`.
3. Update `STORAGE_SECRET_KEY` and `STORAGE_SECRET_KEY_ID` to the new key and ID, then redeploy.
4. Confirm decryption of existing `v2:` (previous key ID) and legacy `v1:` rows continues cleanly.
5. Re-save / rotate stored encrypted BYO keys in KV (`portal:workspace:<orgId>:v1` — dual-written to `tenant_policies.encrypted_dataforseo_key`) and `webhook_endpoints.secret_ciphertext` under the new key ID.
6. Only after zero rows reference the previous key ID, remove `STORAGE_SECRET_PREVIOUS_KEY*`.

## 5. Incident Response & Provider Outage Playbooks

### 5.1 Settlement Retry DLQ (`settlement_retries.status = 'dlq'`)
1. Open `/admin` -> `Platform Ops` -> `Settlement Retry DLQ`.
2. Inspect `source` (`autumn_finalize_hold` vs `dataforseo_settle_batch`), `attemptCount`, and scrubbed `lastError`.
3. If `lastError` contains `Lock not found`, confirm in Autumn dashboard whether the lock already finalized before requeuing (avoid false-positive alerts).
4. If Autumn/network outage resolved, click **Retry** (logs `admin.settlement_dlq_retried` in `audit_logs`).
5. For `Malformed settlement retry JSON` or unknown source (`PermanentSettlementError`), investigate the emitting code path before manual adjustment in `credit_ledger`.

### 5.2 Outbound Webhook DLQ (`webhook_deliveries.status = 'dlq'`)
1. Open `/admin` -> `Platform Ops` -> `Webhook Dead-Letter Queue`.
2. Check `lastHttpStatus` and `lastError` (SSRF blocks surface as `CRAWL_TARGET_BLOCKED` — never disable `url-policy.ts`).
3. Confirm with customer that their endpoint accepts `POST`, validates `x-signature` + `x-timestamp`, and responds `2xx` within timeout.
4. Click **Retry** (logs `admin.webhook_dlq_retried`).

### 5.3 Upstream Vendor Outage (DataForSEO / Autumn / Google)
- **DataForSEO:** Backlinks degrades gracefully to R2 stale cache + first-party HTTP link checks (without fabricating scores). Never route restricted DataForSEO or keyless Ahrefs DR endpoints onto public `/v1/*`.
- **Autumn:** `autumn-webhook.ts` returns `500` on transient failures so Svix retries with `svix-id` dedup; `409` indicates a payload conflict on a reused ID (investigate immediately). `credit_ledger` currently operates in **shadow mode** (`billing_source: "autumn_primary_with_shadow_ledger"`).
- **Suspected secret leak:** Rotate the affected API key (or `STORAGE_SECRET_KEY` ring), inspect `audit_logs` by `organization_id` / `actor_api_key_id` / `ip_hash`, revoke compromised sessions/keys, and document incident timeline.

## 6. GDPR Data Export & Deletion Checklist

1. Authenticate and verify requester owns the account / org (never process unauthenticated requests).
2. Confirm self-serve 14-day deletion cron (`AccountDeletionService.runDueDeletions()` in `src/server.ts`) is active in hosted mode.
3. Verify `purgeUnusedGoogleData()` daily cron runs cleanly for disconnected GSC/GA4 grants.
4. Note retention policy exception requiring **legal counsel review** before launch: `credit_ledger` and `refunds` currently `ON DELETE CASCADE` on `organization_id`; statutory tax/accounting rules may require anonymizing `organization_id` instead of deleting financial records.
5. Verify R2 raw artifacts and cached backlink/audit objects belonging to the deleted tenant are purged alongside SQL rows.
