# Phase 1 Test Report — Autonomous Agency Vertical Slice

**Date:** 2026-11-19 · **Machine:** Windows 11, local dev (`AUTH_MODE=local_noauth`)
**Code under test:** base commit `780782f` + **uncommitted** Phase 1 changes (`src/server/agency/`, agency schemas and migrations, `agency-tools.ts`, cron wiring)
**Detail:** `docs/agency/STEP6-VERTICAL-SLICE.md` (slice + live run), `docs/agency/STEP7-VERIFICATION.md` (guarantees)

---

## 1. Verdict

| Area | Result |
| --- | --- |
| Agency unit + verification tests | **PASS**: 5 files, 38 tests (32 Phase 1 + 6 approval) |
| Human decision step (`agency_decide_run`), live | **PASS**: 9/9 checks, `docs/agency/approval-live-run.json` |
| `pnpm types:check` | **PASS** (after fixing 5 errors in `verification.test.ts`) |
| Schema parity for the 4 new tables | **PASS** (the one schema-parity failure is a timeout in an unrelated check, see §4) |
| MCP test suite | **PASS**: 43 files, 282 tests (re-run today, 129 s) |
| Live end-to-end run against the dev server | **PASS**: recorded in `docs/agency/step6-live-run.json` |
| Full repository suite | **14–18 failures out of 2,119, all pre-existing**: they fail the same way on the untouched base commit (§4) |

Phase 1 is functionally verified. The full suite is **not green** on this Windows machine, but none of the failures come from Phase 1 code.

---

## 2. What Phase 1 delivers

Director → Audit Specialist → Quality Controller → Director, deterministic (no LLM), on four tables (`agency_runs`, `agency_tasks`, `agency_findings`, `agency_events`), exposed as four MCP tools (`agency_start_run`, `agency_tick_run`, `agency_get_run`, `agency_list_runs`) and swept by the existing 5-minute cron. Advertised tools: 85 → **89**. The run stops at `awaiting_approval`; nothing is published or sent.

---

## 3. Results

### 3.1 Agency suite: `pnpm exec vitest run src/server/agency`

| File | Tests | Covers |
| --- | ---: | --- |
| `boundaries.test.ts` | 4 | the core may not import email/billing/referrals/telemetry, or call `fetch(` / `process.env` |
| `quality.test.ts` | 8 | QC pass/warn/fail, off-host URLs, audit-id mismatch, bad counts and severities |
| `orchestrator.test.ts` | 7 | task order, parking on the async crawl, terminal immobility, no publish/send events |
| `verification.test.ts` | 13 | the 9 guarantees below |
| **Total** | **32 passed** | |

Today's re-run of the failing files included `src/server/agency`. It passed there too.

### 3.2 The nine guarantees (`verification.test.ts`)

| # | Guarantee | Result |
| --- | --- | --- |
| 1 | Task persistence: run, tasks and events re-readable after reload | PASS |
| 2 | Delegation order: Specialist → QC → Director, no skipped step | PASS |
| 3 | Tool invocation: tool schemas valid; `AuditService.startAudit` gets exact args | PASS |
| 4 | Quality rejection: off-site and cross-audit evidence rejected, kept, verdict lowered | PASS |
| 5 | Recovery: interrupted `awaiting_external` run resumes without a second crawl | PASS |
| 6 | Duplicate prevention: open run reused; `awaiting_approval` frozen | PASS |
| 7 | Tenant isolation: runs scoped by project | PASS |
| 8 | Error handling: crawler start failure → `failed` + `audit_start_failed`; bad URL rejected | PASS |
| 9 | Cost and permissions: `maxPages` limited to 10–200; cron sweep honours `limit` | PASS |

These tests use an in-memory store and a fixture gateway (**mocked**). They prove the orchestration logic, not a real crawl.

### 3.3 Live run (not mocked): `node scripts/agency/verify-slice-live.mjs`

| Item | Value |
| --- | --- |
| Target | `https://example.com` |
| Tools advertised | 89 |
| Audit | `8368fc28-…`, `completed`, 1/1 pages |
| Tasks | `site_audit` → `quality_review` → `director_review`, all `completed` |
| Findings | 4 collected, **4 validated, 0 rejected** (thin content, no outgoing links, missing meta description, missing H1) |
| Verdict / status | `pass` → `awaiting_approval`, next action +24 h |
| Event trace | planned → started → audit started/progress/collected → QC → director → awaiting approval. No publish, send or email event |
| Wall time | ~18 s |

This was recorded in Step 6 and **not re-run today**. To reproduce: `pnpm dev`, then the script above.

### 3.4 Full suite: `pnpm exec vitest run` (run twice today)

| Run | Files | Tests | Duration |
| --- | --- | --- | --- |
| 1 | 12 failed / 286 passed (298) | **18 failed** / 2,072 passed / 29 skipped (2,119) | 624 s |
| 2 | 13 failed / 285 passed (298) | **14 failed** / 2,072 passed / 33 skipped (2,119) | 647 s |

The failure count changes between runs, which points to timing-dependent (flaky) tests.

---

## 4. Failures: pre-existing, not caused by Phase 1

**Method:** the same 13 failing files were run on a clean worktree of base commit `780782f`, which has no agency code, with the same `node_modules`. **They failed there too** (13 tests in 12 files), with the same tests.

| File | Failure | Likely cause |
| --- | --- | --- |
| `src/lib/pr-preview-access.test.ts` (6) | `spawnSync bash ETIMEDOUT` | shells out to bash; slow or unsuitable on Windows |
| `src/server/lib/string-retention.test.ts` (2), `workflows/site-audit-workflow-helpers.test.ts` (1) | `spawnSync node` error | spawns a child Node with memory flags; times out on Windows |
| `src/db/schema-parity.test.ts` › *no direct `db.batch`* | 5 s timeout | walks all of `src/` synchronously; slow disk/AV scan |
| `features/google/*` (4 files), `auth/workspace-merge`, `stripe-projects/handler`, `reports/…/ReportRepository.query` | hook timed out (10 s) | heavy DB setup in `beforeAll` |
| `features/google/googleOAuthMigration.test.ts` | `EPERM` on `rmSync` of a temp dir | Windows file lock (antivirus/indexer) |
| `server/lib/openrouter.test.ts` (2), `auth/chatgpt-sign-in.test.ts` | timeout / `fetch` called twice | timing-sensitive under load |

The `db.batch` check was confirmed by inspection too: `src/server/agency/` does not call `.batch(`.

None of these are in the agency path. They are worth fixing separately (raise timeouts on Windows, or run the suite in WSL/CI on Linux).

---

## 5. Corrections to other documents

| Document | Claim | Measured today |
| --- | --- | --- |
| `OPENSEO_BASELINE.md` §5 | "Over 2,080 tests pass across 288 files" | 2,072 pass, 14–18 fail, 29–33 skipped, of 2,119 in 298 files. **Updated.** |
| `OPENSEO_BASELINE.md` §3 | agency module 2,850 LOC, "event bus" | `src/server/agency/*.ts` = 3,412 lines incl. tests; it is an append-only event **trace**, not a bus. **Updated.** |
| `MCP_CAPABILITY_MATRIX.md` | 89 tools; 8 hard-blocked vs 39 "requires paid key" | consistent: 85 + 4 agency = 89. The 8 fail at runtime today; the 39 depend on DataForSEO for their main output |
| Step 2 / Step 3 | MCP suite 282 tests, 161 s | 282 tests, 129 s today |

---

## 6. Phase 1.1: recorded human decision (added 2026-11-19, later the same day)

### Problem found
A run in `awaiting_approval` still counts as "open". `findOpenRun` reuses it for the same site, and nothing could ever close it. As a result, **a site could only be audited once**. The Step 6 run on example.com (`run_157874f9-…`) had been blocking re-audits since it was created.

### Change
- `src/server/agency/approval.ts`: `decideRun` approves or rejects a run awaiting approval. A rejection needs a note (≤1000 chars). Approval executes nothing.
- The store gains `updateRunIfStatus`, a compare-and-set on the status (`UPDATE … WHERE id = ? AND status = 'awaiting_approval' RETURNING id`), so only one decision can win.
- The decision is written to the append-only event trace (`approval_granted` / `approval_rejected`, with `decidedBy`, `decidedAt` and `note`). There is no new table and no migration.
- New MCP tool `agency_decide_run` (tools 89 → 90). Its description tells agents to call it only on the user's explicit decision.
- `approval.ts` was added to the boundary guard (no email, billing, telemetry or `fetch`).
- Test fixtures were moved into `agency-test-fixtures.ts` / `verification-test-fixtures.ts` to stay under the 400-line lint limit. Along the way, 5 type errors and 6 lint errors in the earlier `verification.test.ts` were fixed.

### Tests (mocked): `approval.test.ts`, 6 tests, all pass
approve records the decider and starts no work · the decision frees the site for a new run · reject needs a note · a second decision and a non-waiting run are both refused · of two simultaneous decisions, exactly one wins · another project's run is not found.

### Live (real crawl, real D1): `node scripts/agency/verify-approval-live.mjs`, 9/9 PASS
1. `agency_decide_run` is advertised (90 tools)
2. The old Step 6 run is waiting at `awaiting_approval`
3. It blocks a new run for example.com ("An open run already covered this.")
4. Approving closes it: `completed/approved`, with an `approval_granted` event
5. A second decision is refused
6. A new run then starts (`run_c9609ea6-…`)
7. It crawls and reaches `awaiting_approval` with 4 findings
8. Rejecting without a note is refused
9. Rejecting with a note closes it: `completed/rejected`

### Other checks run after the change
- `src/server/agency`, `src/server/mcp`, `src/server/everyapp`, `schema-parity`: 626/627 pass. The one failure is the known `db.batch` timeout. Run alone with `--testTimeout=120000`, `schema-parity.test.ts` passes 304/304.
- `pnpm types:check`: exit 0. `oxlint --type-aware` on changed files: 0 errors.

## 7. Still not covered

- No client-facing report, no budget guard, no finding lifecycle across crawls, no LLM steps. See `IMPLEMENTATION_ROADMAP.md`.
- An approval is a record only. There is nothing to execute yet, because the Technical agent only makes recommendations.
- The full repo suite was not re-run after Phase 1.1. The affected suites listed above were.
