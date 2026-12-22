# Repository Audit (`REPOSITORY_AUDIT.md`)

**Date:** 2026-12-22  
**Branch audited:** `feat/saas-production` (baseline `74a3f52`), remediated on `feat/platform-gate-a`  
**Status:** Gate A baseline complete; Phase 0 CVE remediation and live D1/PG/E2E verification remain open.

## 1. Repository Identity & Git State

| Field                  | Value                                                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Local path             | `C:\Users\onlym\development\open-seo`                                                                               |
| Remote `origin`        | `https://github.com/onlymaz/open-seo.git`                                                                           |
| Remote `upstream`      | `https://github.com/every-app/open-seo.git`                                                                         |
| Baseline branch / HEAD | `feat/saas-production` at `74a3f52` (2026-12-20) — _"Lookup limit is per user: plan limit times workspace members"_ |
| Divergence             | 46 commits ahead of `main` (0 behind); 46 ahead / 26 behind `upstream/main` (upstream reached `v0.1.31`)            |
| Working tree           | Clean before Gate A changes; `.env.local`, `.env.development.local`, `.env.selfhost` are gitignored                 |
| Tracked env files      | Only `*.example` templates                                                                                          |
| Package / License      | `open-seo@0.1.28`, MIT license, `pnpm@10.30.1`                                                                      |

## 2. Inventory

| Metric                                                | Count                                                                                  |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Tracked files                                         | 2,582                                                                                  |
| Tracked `.ts`/`.tsx` files                            | 1,782 (274,348 lines)                                                                  |
| Tracked test/spec files                               | 329 (318 `*.test.ts/tsx` under `src/`)                                                 |
| Drizzle table exports (`src/db/schema.ts`)            | 65 (63 active + 2 unused WordPress tables: `wordpressConnections`, `wordpressChanges`) |
| SQLite SQL migrations (`drizzle/sqlite/`)             | 76 (`0000`–`0075`)                                                                     |
| Postgres SQL migrations (`drizzle/pg/`)               | 54 (`0000`–`0053`)                                                                     |
| MCP tools (`src/server/mcp/server.ts`)                | 90 core + 2 MCP App widget tools (`92` total)                                          |
| Site-audit issue rules (`src/shared/audit-issues.ts`) | 33 deterministic types                                                                 |

## 3. Existing Audit Docs Note

Prior root documents (`PROJECT_AUDIT.md`, `SECURITY_AUDIT.md`, `COMMERCIAL_READINESS.md`, etc.) were dated `2026-11-27` and predated 20+ commits on `feat/saas-production` up to `74a3f52`. This document set supersedes that snapshot.

## 4. Build, Check & Test Status (Baseline 2026-12-22)

- `pnpm run types:check` (`tsc --noEmit`): **PASS** (exit 0)
- `tsc --noEmit -p tsconfig.report-widgets.json`: **PASS** (exit 0)
- `tsc --noEmit -p tests/badseo/tsconfig.json`: **PASS** (exit 0)
- `pnpm run lint` (`oxlint . --type-aware`): **PASS** (0 warnings, 0 errors across 1,603 files / 184 rules)
- `pnpm run knip`: **PASS** (exit 0)
- `pnpm run test:standalone:gateway`: **PASS** (4/4)
- `pnpm run test:ci` (Vitest v5.0.4): **313/319 files passed (2,294/2,303 tests)**; 6 failing files were Windows/environment artifacts (4 Google SQLite `EPERM` on `rmSync` after `client.close()`, `pr-preview-access.test.ts` `bash -c` timeout/failure, `string-retention.test.ts` parallel CPU contention — passed 2/2 isolated in 20.4s)
- `pnpm run format:check`: **FAIL** on 10 local/gitignored files (`scripts/agency/*`, `tests/playwright.win-local.config.ts`)
- `pnpm audit --prod`: **6 CRITICAL, 24 HIGH, 31 MODERATE, 13 LOW** (see `SECURITY_AUDIT.md`)

## 5. Key Risks & Reuse Verdict

- **Keep & harden:** Dual-worker Cloudflare runtime (`open-seo` + `open-seo-audit`), `SiteAuditWorkflow` + `htmlparser2` streaming analyzer + 33 issue rules, `scripts/celld/runtime/crawl-gateway.mjs`, Better Auth + org tenancy + `oseo_` API key infra, DataForSEO `meterDataforseoCalls` hold-and-settle seam, GSC/GA4/IndexNow/Bing Webmaster Tools integrations, 92 MCP tools.
- **Refactor / replace progressively:** KV-backed `workspaceVault.ts` tenant policy & non-atomic quota counter -> relational DB; external Autumn-only state -> local append-only `credit_ledger` + `payment_events`; DataForSEO-only coupling -> provider-neutral adapters + provenance contracts; R2 JSON-blob free backlinks store -> relational graph schema.
- **Defer / gate legally:** Raw DataForSEO redistribution and keyless Ahrefs DR endpoint through any public `/v1/*` API (Gate F).
- **Candidate cleanup (pending owner confirmation):** Dead `wordpressConnections`/`wordpressChanges` exports; 26 unmerged upstream commits (`v0.1.29`–`v0.1.31`).
