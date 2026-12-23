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

- `pnpm run db:generate`: generated SQLite (`0079_*.sql`) and Postgres (`0057_*.sql`) migrations for `backlink_domains`, `backlink_edges`, `backlink_observations`, `serp_observations`, and `rank_observations` (88 tables, `schema-parity.test.ts` **449/449**).
- Removed fabricated backlink scores in `freeBacklinksProvider.ts` (Wikipedia/HN/GitHub `97/90/96`, `spamScore: 0`, `isDofollow: false`, CSV missing-type `isDofollow: true`, empty avg spam `0`, referring-domain fallback `0` -> all `null`).
- Targeted Vitest (`schema-parity.test.ts`, `datasets.test.ts`, `freeBacklinksProvider.test.ts`, `freeBacklinksProvider.ssrf.test.ts`, `freeBacklinksProvider.provenance.test.ts`, `v1.test.ts`): **471/471 passed** across targeted runs.
- `pnpm run types:check` (exit 0), `oxlint . --type-aware` (**0 warnings, 0 errors across 1,654 files**), `knip` (exit 0).

## 9. Not Run Yet / Required Test Layers Before Production

- Playwright E2E suites (`test:e2e`, `test:e2e:free-tools`, `test:e2e:mcp-isolation`) — not executed in this pass
- `test:standalone:runtime` conformance script — requires Docker/Linux shell
- Linux CI run for `pr-preview-access.test.ts` and Windows SQLite teardown verification
- Live D1 and Postgres migration upgrade/rollback tests
- Load/resilience tests (queue saturation, provider slowdown, retry storms, DB contention)
- Billing sandbox matrix (duplicate webhook, out-of-order events, failed payment, partial completion, cancellation, retry, refund, credit expiry, plan change, concurrency)
- Cross-tenant negative tests for future `/v1/*` REST routes
