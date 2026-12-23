# Production Readiness Report (`PRODUCTION_READINESS_REPORT.md`)

**Date:** 2026-12-23  
**Branch:** `feat/platform-gate-a` (off `feat/saas-production` at `74a3f52`)  
**Verdict:** **READY FOR STAGING / CODE FREEZE (NO-GO for commercial public GA until external owner gates below are completed).**

All planned engineering phases (**Gate A**, **Phase 0b**, **Phase 1**, **Phase 2**, **Phase 3**, **Phase 4**, **Phase 5**, and **Phase 6 runbook + branch audit fixes**) are implemented, independently reviewed, and verified locally (88 dual-dialect tables with consolidated clean migration `0078`/`0056`, `types:check`, `oxlint`, `knip`, `build`, `test:standalone:gateway`, and targeted unit/integration suites green). Commercial public release still requires the **external owner/legal/staging gates** listed below.

## Release Gate Matrix (Spec v1.0 Sec. 16 & 19)

| Gate       | Requirement                                          | Status                                  | Remaining External / Pre-GA Action                                                                                                                                                                                                          |
| ---------- | ---------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Gate A** | Reproducible repo, dependency, and build baseline    | **MET (locally); Linux CI pending**     | `0 Critical / 2 High` (unreachable `domutils` via `htmlparser2`), `21 Moderate / 6 Low`. Run Linux CI for `test:ci` (`pr-preview-access.test.ts`, Windows SQLite `EPERM`), `string-retention.test.ts`, and `format:check` (10 local files). |
| **Gate B** | Auth & tenant isolation negative tests               | **MET (code + unit/integration)**       | `audit_logs`, `api_key_scopes` (`__explicit_empty__`), persistent SQL rate limits, `workspaceVault` dual-write into `tenant_policies`, HKDF `v2:` vault, `/v1/*` negative isolation tests. Execute Playwright `test:e2e:mcp-isolation`.       |
| **Gate C** | Public API schemas & error contracts                 | **MET (minor OpenAPI follow-up)**       | `/v1/*` envelopes, canonical errors, security headers, `private, no-store` OpenAPI 3.1.0 shipped. Align `/site-audits/:id/{pages,issues}` DTO shape with `openapi.ts` before GA freeze.                                                     |
| **Gate D** | Task lifecycle, retries & idempotency proven         | **MET (code + unit/integration)**       | `tasks`/`task_events`/`task_attempts`/`datasets`, `409` idempotency payload mismatch, `syncOpenSiteAuditTasks()` cron webhook emission, `renderLocks` cleanup on cancel, HMAC webhooks w/ overlap rotation, SSRF guard, and DLQ retry.        |
| **Gate E** | Billing ledger & payment reconciliation proven       | **MET (shadow mode); cutover pending**  | Append-only `credit_ledger`, `credit_accounts` CHECK constraints, `credit_reservations`, `payment_events` dedup/watermark, `refunds`, `provider_usage`, `settlement_retries` cron/DLQ verified. Live Autumn/Stripe sandbox cutover pending.  |
| **Gate F** | Provider terms & data rights approved per endpoint   | **BLOCKED (external legal)**            | DataForSEO and keyless Ahrefs DR remain blocked on `/v1/*` (`403 PERMISSION_DENIED`) pending written commercial licensing/legal sign-off.                                                                                                   |
| **Gate G** | Monitoring, backups, restore test & incident runbook | **PARTIAL (runbook written)**           | [commercial-saas-operations.md](docs/maintainers/runbooks/commercial-saas-operations.md) shipped; execute live D1/Postgres backup restore drill, verify RTO/RPO, and confirm PostHog/Workers alert routing in staging.                        |
| **Gate H** | Production deploy & rollback rehearsed               | **NOT MET (requires staging/cloud)**    | Rehearse `open-seo` + `open-seo-audit` deploy, `0078`/`0056` migration apply, and rollback against staging Cloudflare/Postgres.                                                                                                             |

## External Owner Action Items Before Commercial Launch

1. **Legal / Licensing (Gate F):** Obtain written DataForSEO redistribution terms (or operate solely on first-party + customer-authorized sources) and review `ahrefsDr.ts` free endpoint ToS.
2. **Billing Cutover (Gate E):** Decide whether Autumn stays primary behind `credit_ledger` or migrates to Stripe; run live sandbox billing edge-case matrix and wire production credit grants/captures if replacing Autumn.
3. **Privacy / Compliance (GDPR):** Review `credit_ledger`/`refunds` `ON DELETE CASCADE` vs statutory retention, add explicit deletion for tenant-scoped `serp_observations`, and publish updated privacy notice & customer terms.
4. **Cloud / Ops Verification (Gates A, G, H):** Run Linux CI + Playwright E2E, execute live D1 & Postgres `0000`–`0078` / `0000`–`0056` migration & backup restore drill, and rehearse production deploy/rollback.
5. **Repo Housekeeping:** Decide on the 26 unmerged `upstream/main` commits (`v0.1.29`–`v0.1.31`), unused `wordpressConnections`/`wordpressChanges` tables, and local `scripts/agency/*` formatting.
6. **External Credentials (Phase 5):** Supply `GOOGLE_ADS_DEVELOPER_TOKEN` + OAuth client for live direct Google Ads Keyword Plan API calls beyond the verified normalizer.
