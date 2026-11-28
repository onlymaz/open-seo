# Step 6 — One Autonomous Vertical Slice

**Status:** implemented and verified against the live dev server.
**Scope:** a test website plus an objective in, a reviewed audit outcome out — with the run stopping short of anything irreversible.

---

## 1. What the slice is

The full loop the brief asked for, using the existing OpenSEO audit capability rather than a new one:

```
Director          receives  (website, objective)
   │              validates both, writes a plan: run + 3 ordered tasks
   ▼
Specialist        invokes   AuditService.startAudit(url, maxPages)
   │              (the same crawl the run_site_audit MCP tool uses)
   │              parks the task on the audit id; polls until terminal
   ▼              harvests issue groups + sample page URLs into findings
Quality Controller validates each finding against the audit record it came from
   │              pass / warn / fail, with a note per finding
   ▼
Director          summarises, records the outcome, schedules the next action
   │              status: awaiting_approval
   ▼
Human             approves. Nothing was published; no message was sent.
```

The run row is the only channel between roles. No agent calls another agent, no step guesses what a previous step did, and any step can be replayed from stored rows.

## 2. Roles as code

| Role               | File                                    | What it does                                                                                                                                                     | What it deliberately does not do                                                                                                                           |
| ------------------ | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Director           | `src/server/agency/director.ts`         | `normalizeTargetUrl`, `planObjective`, `startRun`, `buildDirectorSummary`                                                                                        | Does not crawl, does not score the site. URL validation is **structural** only; the authoritative private-IP/DNS check stays in `AuditService.startAudit`. |
| Specialist         | `src/server/agency/audit-specialist.ts` | `startAuditTask`, `collectAuditTask` — calls `AuditService.startAudit`, then `getStatus` until terminal, then harvests `getAuditIssueGroups` + `listAuditIssues` | Does not decide whether findings are trustworthy.                                                                                                          |
| Quality Controller | `src/server/agency/quality.ts`          | `reviewFindings` — one decision per finding, one verdict per collection                                                                                          | Does not judge SEO merit or writing quality. Rejected findings are **kept**, with the reason.                                                              |
| Orchestrator       | `src/server/agency/orchestrator.ts`     | `tickRun`, `sweepDueRuns`, `runObjective` — one task per call                                                                                                    | Never runs two steps in one call, so a crash can never skip a step.                                                                                        |
| Store              | `src/server/agency/repository.ts`       | D1/Postgres reads and writes; `createRunWithPlan` is atomic                                                                                                      | Holds no state in memory.                                                                                                                                  |
| Runtime            | `src/server/agency/runtime.ts`          | The one place the interfaces meet real OpenSEO services                                                                                                          | Not imported by tests.                                                                                                                                     |

### Why deterministic, not an LLM

Every decision in this slice is a rule a reviewer can re-derive from the stored rows: which task is next (lowest `seq` that is runnable), whether evidence is valid (schema + audit id + host + count), what the summary says (counts of validated findings by severity). No model is invoked, so the verdict is not creditable in the way a model's would be when it changes. There is no LLM in this path; the LLM-shaped work (writing, prioritising, client-facing prose) is a later phase where it can be reviewed before it is sent.

### State model

Four tables, both dialects, parity-enforced by `src/db/schema-parity.test.ts`:

- `agency_runs` — objective, target URL, status, stage, `next_action_kind` / `next_action_at`, `summary_json`, error fields.
- `agency_tasks` — ordered by `seq`, one row per step, `provider_ref` holds the audit id.
- `agency_findings` — severity, title, `evidence_json`, `status` (`proposed` → `validated` / `rejected`), `qc_note`.
- `agency_events` — append-only trace; the only observability this slice has.

Run statuses: `planning` → `awaiting_external` (crawl in flight) → `running` → `awaiting_approval`, with `completed` / `failed` as terminals. `awaiting_approval` is deliberately **not** swept by the cron: no amount of polling turns a waiting human into work.

`agency_claims` and `agency_approvals` from Step 4 are deferred — this slice is single-tenant and publishes nothing, so there is no shared resource to claim and no approval to record beyond the run's own status.

## 3. What "validated" means

The Quality Controller checks each finding against the record it came from:

| Check             | Fails when                                                             |
| ----------------- | ---------------------------------------------------------------------- |
| Evidence parses   | `evidence_json` is malformed or not a `site_audit` record              |
| Audit matches     | the evidence cites a different audit id than the task's `provider_ref` |
| Count is real     | `count < 1` (an "issue" affecting nothing)                             |
| URLs are on-site  | any sample URL's host differs from the target host (`www.` normalised) |
| Severity is known | severity is outside `critical` / `warning` / `info`                    |
| Crawl finished    | the crawl reported `failed` → verdict downgraded to `warn`, not `fail` |

Verdicts:

- `pass` — every finding backed, crawl completed (or there were no findings at all).
- `warn` — some findings rejected, **or** the crawl stopped early. Partial evidence is still evidence; the report must say it is partial.
- `fail` — findings existed and none survived. The run stops with `quality_review_failed` rather than reporting unsupported claims.

A clean audit is a distinct outcome from an untrustworthy one: zero findings + completed crawl = `pass`, and the summary says the site came back clean rather than empty.

## 4. Boundaries this phase had to hold

- **No publishing, no external communication.** No import of `@/server/email`, `@/server/billing`, `@/server/referrals`, `@/server/lib/posthog`, `@/server/trustpilot`, or the telemetry module from the deterministic core; no `fetch(`; no `process.env` read. Enforced by `src/server/agency/boundaries.test.ts`, which reads the source files and fails the build if one of them grows such a dependency.
- **No mocks in the live path.** Provider responses are faked only in `orchestrator.test.ts` and `quality.test.ts`, which use an in-memory store and a fixture gateway. Nothing in `src/server/agency/` contains fixture data.
- **No hidden writes.** The only writes are the four agency tables plus the existing `audits` / `audit_issues` rows the crawl already produces.

## 5. MCP surface

Four project-scoped tools, registered in `registerOpenSeoTools` (so they also reach the Every App gateway):

| Tool               | Kind  | Notes                                                                                                               |
| ------------------ | ----- | ------------------------------------------------------------------------------------------------------------------- |
| `agency_start_run` | write | Plans the run and starts the first step. `maxSteps: 3` so the call returns parked on the crawl instead of blocking. |
| `agency_tick_run`  | write | Advances exactly one step. Safe to repeat.                                                                          |
| `agency_get_run`   | read  | Full snapshot: run, tasks, findings with parsed evidence, events.                                                   |
| `agency_list_runs` | read  | Recent runs for a project with the next scheduled action.                                                           |

Advertised tool count moves 85 → **89**. The Phase 2 capability matrix counts tools that existed then; it is not invalidated, just dated.

The scheduler is wired into the existing 5-minute cron in `src/server.ts` via `sweepDueRuns(limit: 5)`, each run gated on its own `next_action_at`, so cron frequency changes nothing about a run's behaviour.

## 6. Verification

Verification is in two clearly separated tiers.

### 6.1 Automated tests — MOCKED

`pnpm exec vitest run src/server/agency src/db/schema-parity.test.ts`

Result: **5 files / 325 tests passed** (19 of them agency tests).

The fixture gateway returns fixed issue groups; the in-memory store replaces D1. These tests prove the _orchestration_: task order, parking on an async crawl, evidence harvesting, QC decisions, the fail/warn/pass branches, terminal-run immobility, and that the event trace never contains a publish/send/email event. They prove nothing about a live crawl — hence the second tier.

Also asserted by the suite:

- `schema-parity.test.ts` — the 4 tables are identical across sqlite and Postgres (columns, nullability, defaults, enums, PKs, unique tuples, FKs).
- `output-schema-contract.test.ts` — each tool's declared output schema accepts what its handler actually returns.

### 6.2 Live run — REAL

`node scripts/agency/verify-slice-live.mjs`

This speaks MCP over HTTP to the dev server on `:3001` with no mocking anywhere: the Director plans, the specialist calls the real `AuditService.startAudit`, a real crawl of `https://example.com` runs, real rows are written to local D1, and the QC reads them back. The transcript is in `docs/agency/step6-live-run.json`.

See §7 for the recorded result.

## 7. Live result

Recorded in `docs/agency/step6-live-run.json`, produced by `scripts/agency/verify-slice-live.mjs` on 2026-11-19. These are real values, not fixtures:

- Target: `https://example.com` (one small public page — chosen so the crawl is quick and non-invasive).
- Tools advertised: **89**, of which 4 are the agency tools.
- Audit: `8368fc28-905c-4ff9-995d-f92ce21d28ed`, status `completed`, **1 page crawled of 1**.
- Tasks: `site_audit` → `quality_review` → `director_review`, all `completed`.
- Findings: **4 collected, 4 validated, 0 rejected** — all `warning`: thin content, no outgoing links, missing meta description, missing H1. Every one cites `https://example.com/` as its affected URL, which is what that page actually is.
- Director verdict: `pass`, with `recommended next action: client report (not generated by this slice)`.
- Final status: `awaiting_approval`, `next_action_kind = await_approval`, next action at +24h.
- Event trace: `run_planned` → `run_started` → `audit_started` → `audit_progress` → `audit_collected` → `quality_review_completed` → `director_review_completed` → `awaiting_approval`. No publish, send, or email event exists in it.

Timing for that run: ~18 seconds wall clock from `agency_start_run` to `awaiting_approval`, including one real crawl and two poll ticks (the second tick deliberately waits 15s so the crawl can finish).

The point of recording the numbers is that they are falsifiable: re-running the script against the same target either reproduces them or the document is wrong.

## 8. How to run it

```bash
# one-time, in the repo root
pnpm db:migrate:local          # applies drizzle/sqlite/0072_rapid_madame_masque.sql
pnpm dev                       # serves http://localhost:3001 (IPv6 ::1)

# in another shell, after the server is up
node scripts/agency/verify-slice-live.mjs
```

To drive it by hand instead:

```bash
# start
curl -s http://localhost:3001/mcp -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"agency_start_run","arguments":{
      "projectId":"<id>","objective":"Audit the homepage","url":"https://example.com","maxPages":10}}}'

# advance (repeat until awaiting_approval)
... "name":"agency_tick_run" ... "arguments":{"projectId":"<id>","runId":"<run id>"}
```

Notes: the server is IPv6-only on `localhost` — probe `http://localhost:3001`, not `127.0.0.1`. PHP/`curl` style tools that force IPv4 will fail. `local_noauth` accepts these calls as `admin@localhost`, so never expose port 3001 beyond loopback.

## 9. What this slice does not do yet

Listed so the next phase starts from an honest baseline:

1. **No client-facing report.** The Director's summary is JSON. Turning it into a document (and deciding where it lives) is Phase 7.
2. **No fix application.** `Technical agent` remains recommendation-only — there is still no write path to a client site.
3. **No approval record.** `awaiting_approval` is a status, not an audited decision; no `agency_approvals` table yet.
4. **No multi-step autonomy.** One objective plans one audit. Chaining (audit → fix plan → content brief) is a plan-shape change, not an orchestrator change.
5. **No budget guard.** Each tick that starts an audit consumes the project's own audit capacity. The hold/settle shape from Step 5 is where a real budget would attach.
6. **Polling, not events.** The crawl is polled every 60s. `waitForEvent` exists in the codebase and was left unused deliberately — polling has no lost-wakeup failure mode.
