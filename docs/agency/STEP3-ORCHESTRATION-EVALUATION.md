# Step 3 — Orchestration evaluation

**Verdict: extend the existing architecture. Do not add Temporal or LangGraph.**

The repo already contains a working, durable, retrying, resumable orchestration stack — Cloudflare Workflows ×4, Durable Objects ×3, two cron schedules, optimistic-concurrency claiming, and a watchdog that repairs dead runs. It is not a toy: a real crawl of `text-humanize.com` ran to **28/28 pages** on this machine during Step 2 through exactly this machinery.

What is missing is not orchestration. It is **the agent layer above it**: a persisted objective, a plan that can be revised, an LLM inside the durable loop, a human-approval pause, and a budget ceiling that spans features. Every one of those maps onto a primitive this codebase already uses, and two of them (`step.waitForEvent`, `createBatch`) are already wired but unused.

Adding Temporal or LangGraph would mean running a second execution model next to a working one, in a stack whose self-host story is a Workers runtime (`celld`) — the Docker spec rejected exactly that trade for background features, and the reasoning still holds.

---

## 1. What exists, measured

### 1.1 Workflows (4)

| Workflow               | File                                                                                                                                                                                               | Size       | Runs in                                                  | Shape                                                            |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | -------------------------------------------------------- | ---------------------------------------------------------------- |
| `SiteAuditWorkflow`    | `src/server/workflows/SiteAuditWorkflow.ts` (+ `siteAuditWorkflowCrawl.ts` 472 L, `siteAuditWorkflowPhases.ts` 440 L, `site-audit-workflow-helpers.ts` 368 L, `siteAuditWorkflowPersist.ts` 129 L) | 198 L core | **aux worker** `open-seo-audit` (`wrangler.audit.jsonc`) | long fan-out crawl loop, chunked, resumable from a DO scratchpad |
| `RankCheckWorkflow`    | `RankCheckWorkflow.ts` (+ `rankCheckPaths.ts` 316 L, `rankCheckRetries.ts` 262 L, `rankCheckGotoUrls.ts`)                                                                                          | 444 L      | main worker                                              | batch submit → poll → second-read reconciliation                 |
| `AiVisibilityWorkflow` | `AiVisibilityWorkflow.ts`                                                                                                                                                                          | 279 L      | main worker                                              | prepare → live/model rounds → late polls → finalize              |
| `LocalRankWorkflow`    | `LocalRankWorkflow.ts`                                                                                                                                                                             | 81 L       | main worker                                              | grid of paid local searches, 6 per step                          |

Bindings: `SITE_AUDIT_WORKFLOW`, `RANK_CHECK_WORKFLOW`, `AI_VISIBILITY_WORKFLOW`, `LOCAL_RANK_WORKFLOW` (`wrangler.jsonc:30-51`).

All five entry points go through one helper, `src/server/lib/startWorkflow.ts`.

### 1.2 Durable Objects (3)

| DO                    | Backing | Scope                | Role                                                                                                                                    |
| --------------------- | ------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `AuditScratchpad`     | SQLite  | one per `auditId`    | frontier queue + seen-set + link edges + slim page mirror. Exists **because** step outputs cap at ~1 MiB. Self-cleanup alarm at 7 days. |
| `SamChatAgent`        | SQLite  | one per chat session | the in-app LLM agent: tool calls, per-turn credit hold, metered OpenRouter spend, mid-turn compaction                                   |
| `OnboardingChatAgent` | SQLite  | legacy `v1`          | superseded by Sam                                                                                                                       |

Migrations `v1/v2/v3` are declared in `wrangler.jsonc:76-88`. The audit scratchpad was deliberately moved out of the main worker — the config comments that no binding may reference the class name in the same upload.

### 1.3 Schedules (2)

```jsonc
"crons": ["*/5 * * * *", "17 3 * * *"]
```

The 5-minute tick is the real scheduler. Order matters and is deliberate: **watchdog first**, then rank checks, then AI visibility; a watchdog failure is held until after the rank work so it cannot starve it, then rethrown so the invocation still reports failed.

The daily 03:17 tick handles account deletion.

### 1.4 Retry mechanisms (five distinct ones, all in use)

1. **Per-step budgets** — `auditStepConfigs.ts` gives every audit step an explicit timeout and retry limit. The comment records why: defaults (10 min × multiple retries) made production audits **burn ~65 minutes replaying a doomed step** before failing.
2. **Retry is priced, not free** — `LIGHTHOUSE_FETCH_STEP` and `SETTLE_RENDERING_STEP` are `retries: { limit: 0 }` because DataForSEO charges and double-settlement is refused. Cheap steps get 3 retries; paid steps get none.
3. **Create-time retry with existence check** — `startWorkflow` retries the `workflow.create` call (500 ms, 2 s), and on failure checks whether the instance exists anyway, because "a refused create whose instance exists went through and only its reply was lost". This is the anti-double-spawn guard.
4. **Reconciliation reads** — `rankCheckRetries.ts` re-reads a SERP when a keyword that used to rank returns nothing, because Google serves poisoned result pages; best position wins. Domain logic, not plumbing, but it is retry logic with a memory of prior state.
5. **Repair of dead instances** — `reconcileStaleAudits()` scans audits stuck in `running` past `STALE_RUNNING_AFTER_MS`, batches `WATCHDOG_BATCH_LIMIT` at a time, inspects the workflow instance status, and marks failed with `errorCode` + `phase` if the instance is gone.

Terminal conditions use `NonRetryableError` so the engine stops immediately: run no longer active, no keywords, insufficient credits.

### 1.5 Persistent task state

Two layers, and this is the part that matters for an autonomous agency:

- **Engine-level** — every `step.do` result is checkpointed and replayed on resume. That is why `pgStep` exists: `AsyncLocalStorage` does not cross a step boundary, so each DB-touching step reopens its own Postgres client.
- **Domain-level** — the run state is in real tables, not in the workflow: `audits` / `auditPages` / `auditIssues` / `auditLighthouseResults`, `aiTrackers` / `aiPrompts` / `aiRuns` / `aiObservations` / `aiSources` / `aiMatches`, rank-tracking runs and snapshots, plus `data_refresh_claims` (`key`, `organizationId`, `token`, `nextAttemptAt`).
- Every schema is defined twice — D1 `src/db/*.schema.ts` and Postgres `src/db/pg/*.schema.ts` — with `schema-parity.test.ts` enforcing they match.

Status is queryable without the engine: both `AuditService.ts:271` and `aiResearchKeywords.ts:68` call `instance.status()`.

### 1.6 Admission control / claiming

Not a queue, but the same job. Two patterns:

- **Optimistic claim** — `claimDueTracker({ trackerId, observedNextCheckAt })` advances the schedule _before_ starting work, so a failing tracker moves on instead of staying due and crowding out the rest.
- **Budgeted scan** — `scheduledAiVisibility` admits up to `SCHEDULED_ANSWER_BUDGET = 1000` answers per tick with a `TICK_DEADLINE_MS = 2 min` deadline, sized against DataForSEO's 2,000 req/min cap. `scheduledRankChecks` does the same in "task units", with the first start of a tick always admitted so a large config can never starve.

There are **no Queue bindings** anywhere in the repo. Fan-out is cron scan → workflow instance.

### 1.7 Recovery mechanisms

| Mechanism                                 | Where                                                                     | What it recovers from                                                                                                                                   |
| ----------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stale-run watchdog                        | `reconcileStaleAudits`, first block of the 5-min cron                     | OOM/CPU kill, expired instance, workflow that died before `mark-failed`                                                                                 |
| Instance existence check                  | `startWorkflow`                                                           | lost create reply, avoidance of duplicate runs                                                                                                          |
| `terminateStuckWorkflow`                  | `lib/startWorkflow.ts`                                                    | deliberately reclaiming an ID stuck past `STUCK_RUN_AFTER_MS`                                                                                           |
| Idempotent step writes                    | `AuditScratchpad` (`OR IGNORE` / `OR REPLACE`), `LIGHTHOUSE_PERSIST_STEP` | step replay after a lost attempt                                                                                                                        |
| Claim-before-work                         | `claimDueTracker`, `data_refresh_claims`                                  | cron overlap, two ticks doing the same job                                                                                                              |
| Credit-lock settlement in a no-retry step | `SETTLE_RENDERING_STEP`, `renderLocks`                                    | paid work not being charged twice, or leaking a hold                                                                                                    |
| `yieldingStep`                            | `yieldingStep.ts`                                                         | the Docker runtime's per-handler budget (`celld#299`) — sleeps 1 s after 2 min of back-to-back steps so the handler ends and the next step starts fresh |
| 7-day scratchpad alarm                    | `AuditScratchpad`                                                         | orphaned crawl state after a crash                                                                                                                      |

### 1.8 Background workers

One: `open-seo-audit` (`wrangler.audit.jsonc`), a separate Worker with its own binding set that hosts the crawl and the scratchpad. Memory and CPU pressure of a crawl are isolated from the app. This is an existing, proven pattern for "heavy work in a separate process" that a long agency run would reuse.

---

## 2. Runtime evidence (not source reading)

From Step 2, on this machine:

| Check                                                                                | Result                                   |
| ------------------------------------------------------------------------------------ | ---------------------------------------- |
| `run_site_audit` → audit `71769a97-…`                                                | **completed, 28/28 pages**, no paid keys |
| `get_audit_status` / `get_audit_issues` / `get_audit_pages` / `get_audit_lighthouse` | returned real rows                       |
| `submit_indexnow_urls`                                                               | executed, key created                    |
| MCP test suite                                                                       | 43 files, **282 passing**, 161 s         |

So the workflow engine, the aux worker, the scratchpad DO, the D1 state, and the step replay all function locally on `localhost:3001`. The orchestration being evaluated is the one that actually executed.

---

## 3. Gap analysis — agency needs vs what exists

| #   | Agency requirement                                                                                                            | Exists today                                                                                                                                                                                          | Gap                                                       |
| --- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| G1  | A persisted **objective** ("grow organic traffic for client X this quarter") that survives restarts and is revised over weeks | Nothing. Work is always a single typed payload (`auditId`, `runId`, `checkId`)                                                                                                                        | Need `agency_runs` + `agency_tasks`                       |
| G2  | **LLM in the durable loop** — plan, decide, adapt                                                                             | LLM exists only in `SamChatAgent`, a chat DO. A turn is bounded by DO memory; the file records an incident where a DO recovery loop "burned ~$160/day of OpenRouter spend that never reached" billing | Need model calls as checkpointed steps, not as chat turns |
| G3  | **Human approval** gate before spend/destructive action                                                                       | `waitForEvent` is exposed by `yieldingStep` but **called zero times**. No approvals table, no UI                                                                                                      | Cheap to add, currently absent                            |
| G4  | **Budget ceiling across features**                                                                                            | Credits are held per feature (`holdTaskCredits`, `renderLocks`, rank-check estimate/refusal)                                                                                                          | Need one agency-level ceiling consulted by every step     |
| G5  | **Cross-feature sequencing** ("after the audit, research keywords, then write the report")                                    | Cron scans per feature independently; no dependency edge between workflows                                                                                                                            | Need a composer workflow                                  |
| G6  | **Provenance for claims** — which tool output justified this sentence in the client report                                    | Reports and tool outputs both exist, no link between them                                                                                                                                             | Need a claims ledger                                      |
| G7  | **Long-horizon schedule** (weekly cycle per client, not every 5 minutes)                                                      | `computeNextCheckAt` + `claimDue` already does exactly this for rank/visibility trackers                                                                                                              | Pattern exists, not applied to agency cycles              |

G2 is the only one with a real technical constraint behind it, and it is a _memory_ constraint, not a durability one.

---

## 4. Decision: extend vs Temporal vs LangGraph

### 4.1 Criteria

| Criterion                              | Extend Cloudflare Workflows                                | Temporal                                                          | LangGraph                                                    |
| -------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------ |
| Durability of the existing 4 pipelines | already done                                               | would need a second implementation                                | n/a — not a workflow engine                                  |
| Cost at $0                             | **free tier: 3,000 steps/day**; $5/mo for 500k steps/month | self-host a Temporal cluster + Postgres; or Temporal Cloud (paid) | library only, but you still need durable execution under it  |
| Ops burden                             | zero — same deploy                                         | a stateful cluster to run, back up, upgrade                       | none for the library, but you must build durability yourself |
| TypeScript fit                         | first-class, `WorkflowEntrypoint`                          | good TS SDK, heavier mental model                                 | first-class                                                  |
| Local dev                              | already working here (proved)                              | extra service locally                                             | fine                                                         |
| Fits self-host story (`celld` Docker)  | yes, it _is_ the runtime                                   | no — a second runtime next to celld                               | no opinion, but no durability                                |
| LLM graph semantics                    | manual                                                     | manual                                                            | **best in class**                                            |
| Human-in-loop                          | `step.waitForEvent` (unused, available)                    | signals, excellent                                                | interrupt nodes, good                                        |
| Vendor lock                            | moderate — but Docker/`celld` path exists                  | low                                                               | low                                                          |
| Migration risk to what already works   | none                                                       | rewrite 4 working workflows                                       | none                                                         |

### 4.2 Why not Temporal

- It solves durability, retries, and long timers — **all three of which this repo already has, working, measured**.
- It would require reimplementing `SiteAuditWorkflow` (1,600+ lines across 6 files) and the three others, plus a Postgres/Temporal cluster to operate. That is a rewrite of the exact code that just proved itself at 28/28 pages.
- Its payoff would be visible at a scale this project will not reach soon: thousands of concurrent long-running executions with complex cross-workflow dependencies.
- The self-host path is `celld`, a Workers runtime. Temporal inside it means shipping a second runtime for one feature. Spec 0018 already made this call for background features and chose celld.

### 4.3 Why not LangGraph

LangGraph is a good answer to "how do I express an LLM agent as a graph" and a bad answer to "how do I make that graph durable, resumable, and cheap." It has no durable execution of its own; you would bolt checkpointer storage onto it and still own retry, replay, and crash recovery — i.e. rebuild what `step.do` already gives you, in a second model.

It also invites the failure this repo has already been burned by: an unbounded agent loop consuming paid model calls with no durable step boundary to stop it.

**Where it would be right:** if the agency logic became genuinely graph-shaped and model-driven (branching on model judgment at every node, not on data), LangGraph's ergonomics would beat hand-rolling. Even then the honest split is "LangGraph inside a Workflow step", not instead of one.

---

## 5. Proposed extension (maps 1:1 onto existing primitives)

```
agency_runs ── one row per client per cycle (objective, status, budget, next_run_at)
agency_tasks ── plan items: kind, depends_on, state, attempt, output_ref
agency_claims ── every assertion + the tool output that justified it
agency_approvals ── pending human decisions (or step.waitForEvent, see below)

AgencyCycleWorkflow (new class, same WorkflowEntrypoint contract)
  ├─ plan      pgStep → model call, output = task list; idempotency key = (runId, stepNo, promptHash)
  ├─ gated     pgStep → budget check (G4) + policy check → may emit approval request
  ├─ await     step.waitForEvent("approval", { timeout: "7 days" })   ← G3, already in the wrapper
  ├─ exec×N    pgStep → call the SAME service functions the MCP tools call
  │                     (AuditService.start, startRun, ...) — no new action layer
  ├─ verify    pgStep → deterministic checks (did the tool actually succeed? see §6)
  ├─ record    pgStep → agency_claims rows
  └─ schedule  pgStep → next_run_at via computeNextCheckAt (G7, reuse)
```

Why this is cheap:

- **The action layer already exists and is already tested** — the MCP tools and the web UI call the same service functions. An agency step calls a service, not a tool name, so there is no new contract to keep in sync.
- **The scheduler already exists** — the 5-min cron gains one due-scan in the same style as `scheduledRankChecks`, with the same claim-before-work discipline.
- **The approval pause is free** — `waitForEvent` suspends the instance; no CPU, no polling. This is materially better than an approval queue polled every 5 minutes.
- **Budget enforcement reuses the existing credit-hold shape** — one ceiling consulted at `gated`, then per-step holds as today.
- **State lives in tables, not in the workflow** — same dual D1/Postgres schema pattern, one new `schema-parity` entry.
- **Heavy work stays in the aux worker** — the `open-seo-audit` split is the precedent if an agency cycle ever needs its own process.

---

## 6. Limits that will bite (with the numbers)

| Limit                                    | Value                           | Consequence for an agency                                                                                                                                                                                                                                                                                              |
| ---------------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Steps per instance                       | 10,000 default, 25,000 max      | fine for one cycle; a 25k-step plan is a design smell                                                                                                                                                                                                                                                                  |
| Steps included, free tier                | **3,000 per day**               | a cycle of ~100 steps ⇒ ~30 client-cycles/day, then it stalls. Paid: $5/mo, 500k steps                                                                                                                                                                                                                                 |
| Step output                              | ~1 MiB                          | already hit in production (`audit-errors.ts` has a dedicated error code). Never return page arrays or model transcripts from a step — write to a table, return an id                                                                                                                                                   |
| Concurrent outbound connections per step | 6                               | `SEARCHES_PER_STEP = 6` exists for this reason. Parallel tool calls inside one step will silently serialize                                                                                                                                                                                                            |
| Worker memory                            | 128 MB                          | `site-audit-pm-research.md` already flags this as the crawl ceiling. Long LLM contexts belong outside step state                                                                                                                                                                                                       |
| Step wall time                           | unlimited, but CPU-time bounded | a step that thinks for 10 minutes is a timeout risk, not a duration win                                                                                                                                                                                                                                                |
| **Silent partial failure**               | —                               | the Step 2 finding, and the single biggest hazard for §5's `verify` step: `get_serp_results` and `research_keywords` return `isError: false` with `0 of 1 queries succeeded` inside the payload. **A verifier that reads `isError` only will certify work that never ran.** Any agency loop must parse per-item status |
| No auth in local mode                    | —                               | `local_noauth` accepts unauthenticated `tools/call` as `admin@localhost`. Loopback only                                                                                                                                                                                                                                |

---

## 7. When this verdict should be revisited

Falsifiable thresholds — if any of these become true, re-open the Temporal question:

1. A single client cycle legitimately exceeds **25,000 steps**.
2. Sustained volume exceeds **500,000 steps/month** even after batching (i.e. paid Workflows stops being the cheap option).
3. The agency needs **cross-workflow transactions** (roll back workflow A because B failed) — Workflows has no saga primitive, and hand-rolled compensation across four workflows is where hand-rolling stops paying.
4. The product must run **outside Cloudflare/celld** on a runtime that cannot host Workers code — then durability is a portability problem, and a runtime-neutral engine wins.
5. Ops needs **step-level lineage** across hundreds of concurrent runs for debugging, beyond what D1 tables + PostHog provide.

None of these are true today, and #1–#3 are unlikely for a single-tenant SEO agency working one site per client.

---

## 8. Effort

| Piece                                                                                        | Rough size   | Risk                                                      |
| -------------------------------------------------------------------------------------------- | ------------ | --------------------------------------------------------- |
| `agency_runs` / `agency_tasks` / `agency_claims` / `agency_approvals` (dual schema + parity) | ~400 L       | low — copy an existing feature's shape                    |
| `AgencyCycleWorkflow` skeleton (plan → gate → await → exec → verify → record)                | ~350 L       | low — every primitive already used in-repo                |
| Planner step (model call with idempotency key + token/credit cap)                            | ~150 L       | medium — the cost-control part is where Sam got burned    |
| Verifier (per-item status parsing, retry/degrade/escalate)                                   | ~120 L       | **medium — this is the correctness-critical piece**       |
| Cron due-scan + claim                                                                        | ~80 L        | low                                                       |
| Approval surface (read pending, send event)                                                  | ~200 L       | low                                                       |
| **Total**                                                                                    | **~1,300 L** | under the size of `SiteAuditWorkflow`'s crawl files alone |

Compare: a Temporal migration is a rewrite of 4 workflows (~1,000 L of run logic) plus a cluster, for capability that is already present.

---

## 9. Bottom line

The TypeScript architecture **can** support the proposed autonomous agency. It is not merely adequate — the hard parts (durable steps, replay, priced retries, admission control, dead-run repair, per-run scratch storage) are already built and were observed working at runtime today.

The build is an **agent layer on top**, roughly 1,300 lines, not a new orchestration platform. Two primitives already wired but unused (`step.waitForEvent`, `createBatch`) close the human-approval and fan-out gaps for free.

The genuine risks are not architectural:

1. **Per-item failure disguised as success** — must be fixed before any autonomous loop runs.
2. **Unbounded model spend** — Sam's history shows what a recovery loop can do to a bill; cap it at the step, not the turn.
3. **The free-tier step budget** — 3,000/day is real and shared with existing audits and rank checks.
