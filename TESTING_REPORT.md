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

## 5. Not Run Yet / Required Test Layers Before Production

- Playwright E2E suites (`test:e2e`, `test:e2e:free-tools`, `test:e2e:mcp-isolation`) — not executed in this pass
- `test:standalone:runtime` conformance script — requires Docker/Linux shell
- Linux CI run for `pr-preview-access.test.ts` and Windows SQLite teardown verification
- Live D1 and Postgres migration upgrade/rollback tests
- Load/resilience tests (queue saturation, provider slowdown, retry storms, DB contention)
- Billing sandbox matrix (duplicate webhook, out-of-order events, failed payment, partial completion, cancellation, retry, refund, credit expiry, plan change, concurrency)
- Cross-tenant negative tests for future `/v1/*` REST routes
