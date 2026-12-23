# Testing Report (`TESTING_REPORT.md`)

**Date:** 2026-12-22  
**Branch:** `feat/platform-gate-a` (off `feat/saas-production` at `74a3f52`)  
**Environment:** Windows, Node.js, `pnpm@10.30.1`, Vitest `5.0.4`

## 1. Baseline Full-Suite Runs (Before Gate A Edits)

| Command                                        | Result                          | Details                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm run types:check`                         | **PASS**                        | Exit 0                                                                                                                                                                                                                                                                                     |
| `tsc --noEmit -p tsconfig.report-widgets.json` | **PASS**                        | Exit 0                                                                                                                                                                                                                                                                                     |
| `tsc --noEmit -p tests/badseo/tsconfig.json`   | **PASS**                        | Exit 0                                                                                                                                                                                                                                                                                     |
| `pnpm run lint` (`oxlint . --type-aware`)      | **PASS**                        | 0 warnings, 0 errors across 1,603 files / 184 rules                                                                                                                                                                                                                                        |
| `pnpm run knip`                                | **PASS**                        | Exit 0                                                                                                                                                                                                                                                                                     |
| `pnpm run test:standalone:gateway`             | **PASS**                        | 4/4 passed                                                                                                                                                                                                                                                                                 |
| `pnpm run test:ci`                             | **PARTIAL (Windows artifacts)** | 313/319 files passed (2,294/2,303 tests). Failing 6 files: 4 Google SQLite tests (`EPERM` on `rmSync` after `client.close()`), `pr-preview-access.test.ts` (`spawnSync bash ETIMEDOUT`/exit 1 on Windows), `string-retention.test.ts` (CPU contention; **passed 2/2 in isolation, 20.4s**) |
| `pnpm run format:check`                        | **FAIL**                        | 10 local/gitignored files flagged (`scripts/agency/*`, `tests/playwright.win-local.config.ts`)                                                                                                                                                                                             |

## 2. Gate A Targeted Regression Tests (After Edits)

New and updated regression tests added on `feat/platform-gate-a`:

- `src/server/lib/audit/url-policy.test.ts`: full IPv4/IPv6 CIDR blocklist (`169.254.169.254`, `172.16.0.1`, `100.64.0.1`, `0.0.0.0`, `192.0.2.1`, `::ffff:169.254.169.254`, `0:0:0:0:0:ffff:7f00:1`, `64:ff9b::127.0.0.1`, `2002:7f00:1::`, `ff02::1`, userinfo), fail-closed DoH error/status tests, fresh `Response` per parallel lookup.
- `src/server/features/backlinks/services/freeBacklinksProvider.ssrf.test.ts`: blocks metadata/private/mapped-IPv6 URLs before fetch, passes `redirect: "manual"`, rejects redirect hops into `127.0.0.1`.
- `src/server/lib/dataforseo/envelope.test.ts`: verifies `parseTaskItems` preserves `billing` via `DataforseoChargedTaskError` when `items` fails Zod validation.
- `src/server/billing/auto-reload.test.ts`: verifies out-of-order `failed`/`succeeded` events older than `autoReloadFailure.at` are ignored.
- `src/server/portal/workspaceVault.test.ts`: verifies both `hosted` and `password` modes refuse `DEV_FALLBACK_KEY_MATERIAL`.
- `src/db/schema-parity.test.ts`: now includes `stripe-projects.schema.ts` (334/334 passing).
- `src/server/lib/scrape.test.ts`, `src/server/features/audit/services/AuditService.crawlerAccess.test.ts`, and `src/server/mcp/tools/site-audit-tools.test.ts`: updated DoH stubs to return `{ Status: 0, Answer: [{ type: 1, data: "93.184.216.34" }] }` instead of relying on fail-open 404/429/NODATA handling.

## 3. Phase 0b Dependency Upgrade & Regression Results

- `pnpm audit --prod --audit-level=high`: **0 CRITICAL, 2 HIGH** (`htmlparser2 > domutils` unreachable), **21 MODERATE, 6 LOW** (down from 6 Critical / 24 High / 31 Moderate / 13 Low).
- Targeted Vitest (`src/server/auth/`, `src/server/mcp/`, `src/server/stripe-projects/`, `page-analyzer.test.ts`, `src/lib/auth-*.test.ts`): **53/54 passed** initially; the 1 failing file (`site-audit-tools.test.ts`, stale NODATA DoH mock from Gate A) was fixed and re-ran **6/6 passed**.
- Post-cleanup `chatgpt-sign-in.test.ts` + `stripe-projects/handler.test.ts` (**20/20 passed**), `pnpm run types:check` (exit 0), `oxlint . --type-aware` (0 errors/warnings), `knip` (exit 0), and `pnpm run build` (exit 0).

## 4. Phase 1 Governance & Independent Review Verification

- `pnpm run db:generate`: generated SQLite (`0076_bored_felicia_hardy.sql`) and Postgres (`0054_naive_misty_knight.sql`) migrations for `audit_logs`, `api_key_scopes`, `tenant_policies`, `tenant_monthly_usage`, and `rate_limit_buckets`.
- `src/server/platform/governance/governance.test.ts` (real in-memory SQLite): cross-tenant audit isolation, HMAC IP hashing, secret/value redaction (`oseo_...`, `Bearer`, JWT, `apiPassword`), scope enforcement + explicit-empty sentinel denying legacy `mcp:access`, parallel 10-way atomic quota race (strictly 3/10 allowed), quota release clamping at 0, persistent fixed-window rate limiting + window validation + expiry purge.
- Post-review regression suite (`governance.test.ts`, `workspaceVault.test.ts`, `api-key-auth.test.ts`, `schema-parity.test.ts`, `src/server/lib/dataforseo/`, `src/server/auth/`): **33/33 files, 557/557 tests passed**.
- `oxlint . --type-aware`, `knip`, and `pnpm run build`: verified in Phase 1 completion run.

## 5. Phase 2 REST `/v1/*`, Task Lifecycle & Webhooks Verification

- `pnpm run db:generate`: generated SQLite (`0077_silky_domino.sql`) and Postgres (`0055_nostalgic_king_cobra.sql`) migrations for `tasks`, `task_events`, `task_attempts`, `datasets`, `webhook_endpoints`, and `webhook_deliveries` (`schema-parity.test.ts` 389/389).
- Independent Phase 2 security review (`88427a8e-816b-4f42-8e08-58c780034d63`) findings fixed: standalone `crawl-gateway.mjs` POST webhook support (bounded 256 KiB body + allowlisted headers), subset scope attenuation on `POST /v1/auth/api-keys`, server-side `hooks.after` guard in `auth.ts`, atomic webhook claim lease + rotation CAS + fresh signing timestamp + `lastHttpStatus`, atomic `transitionTask` returning `{ task, transitioned }`, cancel-before-remove protecting completed audits, idempotency payload-mismatch `409` + length cap, pre-auth IP rate limit, tenant policy enforcement on mutations, public DTO sanitization, exact Gate F base-path matching, security headers on `/v1/*`, and `private, no-store` OpenAPI cache header.
- `pnpm run test:standalone:gateway` (4/4), `v1.test.ts` (7/7), `url-policy.test.ts`, `chatgpt-sign-in.test.ts`, `schema-parity.test.ts`: **429/429 passed**.

## 6. Phase 3 Developer Portal & Admin Ops Verification

- Implemented `/developers` (`DeveloperPortal`, `OpenApiReference`, `WebhooksPanel`), `/settings` tab link, `src/serverFunctions/platform.ts`, and `/admin` `Platform Ops` tab (`AdminOpsPanel`).
- Verified `types:check`, `oxlint . --type-aware`, `knip`, and `pnpm run build` (all 4 bundles including regenerated `routeTree.gen.ts`).

## 7. Phase 4 Ledger-First Billing & Unit Economics Verification

- `pnpm run db:generate`: generated SQLite (`0078_wealthy_shadow_king.sql`) and Postgres (`0056_chemical_firebird.sql`) migrations for `credit_accounts`, `credit_ledger`, `credit_reservations`, `payment_events`, `refunds`, `provider_usage`, and `settlement_retries` (83 tables, `schema-parity.test.ts` **424/424**).
- Independent Phase 4 billing/security review (`b3a7aa57-1f3a-4bf4-97e9-d0617764a7a7`) caught 3 Critical + 6 High + 7 Medium issues — fixed ALL code defects: `dataforseo_settle_batch` cron handling + `PermanentSettlementError` immediate DLQ + lease ownership check, tenant-scoped `(organization_id, idempotency_key)` unique indexes + `entry:` key namespacing, PG `bigint({ mode: "number" })` for micros/balances, atomic conditional webhook retry claims + payload-hash conflict on insert race + HTTP `409` + `webhook-id` header parity + non-terminal wait-reason ignoring, `isUniqueViolation` reuse + recursive `isCheckConstraintError`, `settleReservation` mismatch rejection + bounded TTL + ordered expiry sweep, SQL `SUM`/`GROUP BY` unit economics, exact SQL `countDlq()` + Settlement DLQ UI/retry in `/admin`, honest `billing_source: "autumn_primary_with_shadow_ledger"` on `/v1/account/credits`, and `subscription.test.ts` mock alignment.
- Targeted Vitest (`schema-parity.test.ts`, `CreditLedgerService.test.ts`, `PaymentEventsService.test.ts`, `request-slots.test.ts`, `v1.test.ts`, `auto-reload.test.ts`, `subscription.test.ts`): **473/473 passed**.
- `pnpm run types:check` (exit 0), `oxlint . --type-aware` (**0 warnings, 0 errors across 1,646 files**), `knip` (exit 0), `pnpm run build` (exit 0, all 4 bundles).

## 8. Phase 5 Independent Data Engines & Provenance Verification

- Removed fabricated backlink scores in `freeBacklinksProvider.ts` (Wikipedia/HN/GitHub `97/90/96`, `spamScore: 0`, `isDofollow: false`, CSV missing-type `isDofollow: true`, empty avg spam `0`, referring-domain fallback `0` -> all `null`).
- Targeted Vitest (`schema-parity.test.ts`, `datasets.test.ts`, `freeBacklinksProvider.test.ts`, `freeBacklinksProvider.ssrf.test.ts`, `freeBacklinksProvider.provenance.test.ts`, `v1.test.ts`): **471/471 passed** across targeted runs.
- `pnpm run types:check` (exit 0), `oxlint . --type-aware` (**0 warnings, 0 errors across 1,654 files**), `knip` (exit 0), `pnpm run build` (exit 0, all 4 bundles).

## 9. Phase 6 Full Verification Sweep, Consolidated Migration Fix & Final Audit

- **Full sweep (`task-1131`):** `types:check` (0), `tsconfig.report-widgets.json` (0), `tests/badseo/tsconfig.json` (0), `oxlint . --type-aware` (**0 warnings, 0 errors across 1,654 files**), `knip` (0), `test:standalone:gateway` (**4/4**), `pnpm audit --prod --audit-level=high` (**0 Critical, 2 High** unreachable `domutils`). `test:ci` surfaced **2,422/2,441 passed**; 10 failures stemmed from stale-snapshot migration diffs in `0078_wealthy_shadow_king.sql`/`0056_chemical_firebird.sql`, 4 were baseline Windows Google SQLite `EPERM`, 1 was baseline Windows `pr-preview-access.test.ts` bash timeout, and 1 was `string-retention.test.ts` (Node v26 Windows GC flake: 2/2 baseline, 1/2 isolated on `tool output`).
- **Consolidated migration fix (`drizzle/sqlite/0078_shocking_lyja.sql`, `drizzle/pg/0056_windy_lester.sql`):** Regenerated cleanly from `f0da7fd` with `CREATE TABLE` SQL for all 12 Phase 4+5 tables (88 total). Re-ran all 10 migration-dependent suites + `schema-parity.test.ts`: **11/11 files, 506/506 tests passed** (`sqliteMigrations.test.ts` applies `0000`–`0078` cleanly from scratch).
- **Final independent branch audit (`6bd327a8-c1c7-44a7-a215-c4e6ad91b28e`):** Fixed the P0 migration defect, `workspaceVault` -> `tenant_policies` dual-write, 5-min cron `syncOpenSiteAuditTasks()` for push webhooks, `captureCreditsConsumed` error isolation + direct `finalizeHold` in `dataforseo_settle_batch`, `renderLocks` KV persist/release in `AuditService.remove`, stripped heuristic `spamScore` from `backlink_edges` dual-writes, `winner.capturedCredits === actual` check on reservation race replay, `attemptCount` increment on settlement lease claim, expanded `AuditLogService` secret patterns (`whsec_`/`am_sk_`/`sk_`), and corrected ops runbook KV wording.
- **Post-audit verification:** 11 targeted suites (`sqliteMigrations`, `schema-parity`, `CreditLedgerService`, `PaymentEventsService`, `subscription`, `workspaceVault`, `v1`, `governance`, `AuditService.crawlerAccess`, `freeBacklinksProvider`, `freeBacklinksProvider.provenance`) **519/519 passed**; final `types:check` (0), `oxlint . --type-aware` (**0 warnings, 0 errors across 1,654 files**), `knip` (0), and `pnpm run build` (0, all 4 bundles) all passed.

## 10. Phase 7 Live `/v1/*` SEO Endpoints & Security Hardening Verification

- **Endpoints added:** 4 always-on first-party / customer-OAuth endpoints (`POST /v1/on-page/analyze`, `POST /v1/backlinks/verify`, `GET /v1/backlinks/graph`, `POST /v1/keywords/google-ads/direct`) + 15 DataForSEO-backed endpoints gated off by default behind `ENABLE_VENDOR_V1_API=true` (`keywords/overview|suggestions`, `serp/live|locations`, `rank-tracking/configs[/{config_id}/results]`, `backlinks/summary|rows|referring-domains`, `domain/overview|ranked-keywords|top-pages`, `local-seo/search`, `ai-visibility/trackers|responses`).
- **Independent Phase 7 security review (`2d4c8acf-e29b-473c-8670-b55a6eafb520`) findings fixed:**
  - Wrapped `route.handle(...)` in `withWorkspaceProviderContext(caller.organizationId, ...)` so BYO keys, workspace status checks, `allowSharedAgencyKey`, and monthly quotas apply in non-hosted/portal modes.
  - Added per-route rate limits (`on-page/analyze`, `backlinks/verify`, `google-ads/direct`, `serp/live`: 60/min/org; `ai-visibility/responses`: 30/min/org) and non-secret `AuditLogService.record` calls on mutating, BYO-token, and billed vendor routes (added `developertoken` to redaction keys).
  - Hardened `onPageFetch.ts` (hop-5 check before re-validation, `Content-Type` HTML guard, safe fetch/body timeout mapping to `503`), `handleGoogleAdsDirect` (reject control/whitespace chars, `redirect: "manual"`, non-OK body cancel, 1 MB cap, `400/404/422 -> INVALID_REQUEST`, malformed JSON -> `503`), `google-ads-direct.ts` (`raw.trim() === ""` and bounded `year`), `handleBacklinkGraphGet` (`resolveTargetApexDomain`), `mapAppErrorToApiResponse` (`UNKNOWN_LOCATION -> 400`, HSTS `request` pass-through), and `scripts/celld/runtime/crawl-gateway.mjs` (split `blockedV4`/`blockedV6` `BlockList` blocking both `::ffff:0:0/96` and `::ffff:0:0:0/96` without bleeding onto IPv4 `1.1.1.1`).
  - Removed `ENABLE_VENDOR_V1_API` env flag disclosure from unauthenticated `403`, added `405 Method Not Allowed` with `Allow` header, enforced `400` on missing `project_id`, constrained `result_limit` to `150 | 300 | 500`, normalized `web_search_country_code`, capped `q` length on `serp/locations`, and updated OpenAPI 3.1 parameters.
- **Verification run (`task-1407`, exit 0):**
  - `vitest`: **3/3 files, 11/11 tests passed** (`seo-first-party.test.ts` 3/3, `seo-vendor.test.ts` 2/2, `v1.test.ts` 6/6)
  - `pnpm run test:standalone:gateway`: **4/4 passed**
  - `pnpm run types:check`: **0 errors**
  - `pnpm run lint` (`oxlint . --type-aware`): **0 warnings, 0 errors across 1,663 files / 184 rules**
  - `pnpm run knip`: **0 issues**
  - `pnpm run build`: **0 errors** (all 4 bundles: `report-widgets`, `client`, `server`, `open_seo_audit`)

## 11. Not Run Yet / External Environment Requirements Before Commercial GA

- Playwright E2E suites (`test:e2e`, `test:e2e:free-tools`, `test:e2e:mcp-isolation`) — not executed in this pass
- `test:standalone:runtime` conformance script — requires Docker/Linux shell
- Linux CI run for `pr-preview-access.test.ts` and Windows SQLite teardown verification
- Live D1 and Postgres migration upgrade/rollback tests
- Load/resilience tests (queue saturation, provider slowdown, retry storms, DB contention)
- Billing sandbox matrix (duplicate webhook, out-of-order events, failed payment, partial completion, cancellation, retry, refund, credit expiry, plan change, concurrency)
- Cross-tenant negative tests for future `/v1/*` REST routes
