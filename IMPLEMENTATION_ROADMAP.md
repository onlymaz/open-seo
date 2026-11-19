# Implementation Roadmap — Autonomous SEO Agency on OpenSEO

**As of:** 2026-11-19 · **Budget:** $0 unless marked **PAID**
**Built on:** `ORCHESTRATION_DECISION.md`, `AUTONOMOUS_AGENCY_ARCHITECTURE.md`, `COMMERCIAL_CODE_DEPENDENCIES.md`, `SKILLS_AUDIT.md`

---

## Where we are

| Item | State |
| --- | --- |
| Baseline, capability matrix, skills audit, orchestration decision, architecture, commercial analysis | done (this document set) |
| Phase 1 vertical slice: Director → Audit Specialist → Quality Controller, 4 tables, 4 MCP tools, cron sweep | **built and verified** (`PHASE1_TEST_REPORT.md`) |
| Phase 1 code in git | committed on branch `feat/agency-phase1` (not pushed) |
| Phase 1.1 recorded approval decision (`agency_decide_run`) | **built and verified live** (`PHASE1_TEST_REPORT.md` §6). It fixed runs that blocked re-audits forever |
| Env config (checked for presence only, values not read) | `AUTH_MODE=local_noauth`; `DO_NOT_TRACK`, `DATAFORSEO_API_KEY`, `GOOGLE_CLIENT_ID` **unset** |

---

## Phase 0 — Lock in Phase 1 (≈½ day, $0)

| # | Task | Done when |
| --- | --- | --- |
| 0.1 | ✅ Commit Phase 1 on a branch (`feat/agency-phase1`) | done 2026-11-19 |
| 0.2 | Add `DO_NOT_TRACK=1` to `.env.local` | heartbeat stops (it is on by default) |
| 0.3 | Bind the dev server to loopback only; never expose `:3001` (no auth in `local_noauth`) | confirmed |
| 0.4 | ✅ Resolve the doc number mismatches listed in `PHASE1_TEST_REPORT.md` §5 | done 2026-11-19 |
| 0.5 | Make the Windows-flaky tests pass locally (timeouts, `EPERM` temp dirs, bash/node spawns), or run the full suite in WSL/CI | full suite green |

## Phase 1.5 — Client-ready output (≈2–3 days, $0)

| # | Task | Size | Done when |
| --- | --- | --- | --- |
| 1.1 | Switch to `AUTH_MODE=password` so report share links work (blocking item A1) | config | a saved report opens from a share link |
| 1.2 | Director `report.client` task: turn `summary_json` into a saved report via `ReportService` | ~150 L | run ends with a report id |
| 1.3 | ✅ Approve/reject MCP tool (`agency_decide_run`); `awaiting_approval` → `completed` only through a recorded decision (event trace, compare-and-set). A separate `agency_approvals` table is deferred until multi-step approvals exist | done | decision, user and time stored |
| 1.4 | `src/shared/brand.ts`: stop "OpenSEO"/`openseo.so` reaching clients (A3) | ~100 L | MCP links and the report show your brand |
| 1.5 | Pick a product name; keep `LICENSE`; add "Built on OpenSEO (MIT)" | — | README updated |

## Phase 2 — Real cycle: findings lifecycle + budget (≈1 week, $0)

| # | Task | Size |
| --- | --- | --- |
| 2.1 | Finding fingerprint + lifecycle across crawls (`open` → `fixed_pending_verification` → `verified_fixed` / `regressed`) | ~200 L |
| 2.2 | `verify.audit_recheck`: fresh crawl next cycle closes or regresses findings | ~120 L |
| 2.3 | Budget: hold/settle API with the balance from `agency_runs` (A2); `estimate()` reads `dataforseo/pricing.ts` (A5) | ~150 L |
| 2.4 | Weekly cadence via `computeNextCheckAt`; kill switch (`paused`) checked every tick | ~80 L |
| 2.5 | `agency_claims` ledger + L2/L3 evidence gate for every report sentence | ~150 L |
| 2.6 | Optional: move the tick loop into an `AgencyCycleWorkflow` with `step.waitForEvent("approval")` | ~350 L |

**Done when:** two consecutive weekly runs on a test site show a finding move from `open` to `verified_fixed` after a real fix.

## Phase 3 — Analytics agent (≈3 days, $0)

| # | Task |
| --- | --- |
| 3.1 | **You:** create a free Google Cloud OAuth client; set `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` |
| 3.2 | Analytics agent (deterministic, no model): GSC + GA4 snapshots, deltas computed in code, matching windows only |
| 3.3 | Add the outcome section to the client report (clicks, impressions, CTR, position, organic sessions) |

Unlocks 11 tools. This is the only agent that shows whether the work moved traffic.

## Phase 4 — Paid research agents (≈1–2 weeks, **PAID**)

**Decision gate:** DataForSEO, about **$50 minimum prepaid**. Without it this phase is skipped and the agency stays Technical + Analytics.

| # | Task |
| --- | --- |
| 4.1 | Per-item status parser shared by all DataForSEO calls (fixes the `isError: false` / `0 of N succeeded` hazard) **before** any agent uses them |
| 4.2 | Keyword Research agent (+ clustering, one bounded LLM call) |
| 4.3 | Competitor Intelligence (SERP share and AI share kept separate) |
| 4.4 | Local SEO (only for clients with a location in `project_context`) |
| 4.5 | Backlink prospect sheet (analysis only; a human sends) |

## Phase 5 — Content briefs (≈1 week, $0 + LLM cost)

| # | Task |
| --- | --- |
| 5.1 | Write skills: `content-brief`, `content-outline`, `content-draft`, `content-edit` |
| 5.2 | Content agent: brief from `SearchOpportunityService` striking-distance queries → markdown export |
| 5.3 | L4 SEO rules + L5 LLM critic (flags only) |
| 5.4 | **Decision:** publish target (export only / WordPress / Shopify / webhook). Until then a human publishes |

LLM calls need an API key and cost money per call (**PAID**, small). Cap them with `maxUsd` per task.

## Phase 6 — Cleanup (after the agency ships)

Remove the hosted-only modules listed in `COMMERCIAL_CODE_DEPENDENCIES.md` §3 in their own PR, with the full test suite green before and after.

---

## Decisions you need to make

| # | Decision | Needed by |
| --- | --- | --- |
| D1 | Product name | Phase 1.5 |
| D2 | `password` auth mode (recommended) vs staying `local_noauth` | Phase 1.5 |
| D3 | Single-tenant vs multi-client | Phase 2 |
| D4 | DataForSEO: pay or stay free | Phase 4 |
| D5 | Content publish target | Phase 5 |
| D6 | Approval surface: web UI or CLI | Phase 1.5 |

## Cost summary

| Item | Cost |
| --- | --- |
| Phases 0–3, 6 | **$0** |
| Cloudflare Workflows above 3,000 steps/day | $5/month (**PAID**, not needed at ~30 client-cycles/day) |
| DataForSEO (Phase 4) | about $50 prepaid minimum (**PAID**, optional) |
| LLM for content (Phase 5) | pay per call (**PAID**, small, capped) |
