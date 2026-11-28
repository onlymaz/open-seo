# Step 4 — Autonomous agency design

Companion to `STEP3-ORCHESTRATION-EVALUATION.md`. Step 3 established the execution substrate; this defines the agents that sit on it.

Every tool name below is from the live `tools/list` (85 tools, Step 2). Every service path exists in `src/server/features/`. Where a capability does **not** exist in the repo, it is stated plainly rather than designed around.

---

## 0. What this design refuses to do

Four patterns are rejected up front, because each one is the default and each one is wrong here:

1. **Nine chat agents messaging each other.** Agent-to-agent conversation is unbounded, unauditable, and the dominant cost sink in multi-agent systems. Agents here **never talk to each other** — they read and write shared tables, and the Director reads task outputs. There is no message bus.
2. **An LLM in every step.** Most of the work is deterministic: crawl a site, pull GSC rows, refresh keyword metrics. Wrapping those in a model call adds cost, latency, and a failure mode for zero benefit.
3. **A separate process per agent.** Nothing here needs its own Worker. One composer workflow plus a typed task table.
4. **Fully autonomous writes.** The repo has **no write path to a client's website**. No CMS integration, no FTP, no Shopify article API, no WordPress client. "The agent fixed your title tags" is not implementable today, and a design that pretends otherwise is fiction.

---

## 1. The reuse story: three layers, one code path

The single most important architectural decision: **agents execute services, not tools.**

```
┌──────────────────────────────────────────────────────────────┐
│ L3  Skills (.agents/skills/*/SKILL.md)                       │
│     Prompt playbooks. Loaded only by LLM-backed agents.      │
├──────────────────────────────────────────────────────────────┤
│ L2  MCP tools (src/server/mcp/tools/*.ts) — 85 advertised    │
│     External contract. Same functions, JSON boundary, auth.  │
├──────────────────────────────────────────────────────────────┤
│ L1  Services (src/server/features/*/services/*.ts)           │
│     Where work actually happens. Typed, in-process, no auth. │
└──────────────────────────────────────────────────────────────┘
```

**Rule: an agent's declared `tools` and its `services` must resolve to the same code path.** The MCP handler is a thin adapter over the service — `run_site_audit` calls `AuditService`, it does not reimplement it. So:

- Agents call **L1** (typed, no JSON round-trip, no auth ceremony, stack traces).
- Agents **declare** their **L2** names, because that is the public contract: the same action must be drivable from Claude Code, a remote MCP client, or the agency runtime. One allowlist, two entry points.
- **L3** skills are loaded only where a model actually reasons.

This gives a boot-time conformance test that closes the exact bug class Step 2 exposed:

```ts
// src/server/agency/conformance.test.ts
for (const agent of AGENTS) {
  for (const name of agent.tools) {
    expect(toolRegistry.has(name)).toBe(true); // fails if the registry drifts
  }
}
```

Step 2 found the static parser inventing two tools (`show_serp_results`, `show_search_console_performance`) that only exist for MCP-Apps clients. An agent allowlist built from source would have shipped with the same phantom. This test makes that a red build.

### Skill → agent map

15 SEO-facing skills exist. They map as follows; the rest (13 contributor skills) are irrelevant to the agency.

| Agent                   | Skills loaded                                                   |
| ----------------------- | --------------------------------------------------------------- |
| SEO Director            | `seo-coach`, `seo-report`, `seo-project-setup`, `setup-openseo` |
| Keyword Research        | `keyword-research`, `keyword-clustering`                        |
| Technical SEO           | `seo-audit`, `verify-local-mcp`                                 |
| Competitor Intelligence | `competitor-analysis`, `competitive-landscape`                  |
| Content & Publishing    | **none exist** — gap, see §6.5                                  |
| Backlink Outreach       | `link-prospecting`                                              |
| Local SEO               | `local-seo`                                                     |
| Analytics               | _(none; `seo-report` partially)_                                |
| Quality Controller      | _(none — deterministic)_                                        |

---

## 2. Three execution modes

Every task declares one. This keeps spend proportional to judgment required.

| Mode            | What runs                                  | Used by                                                         | Cost control                                                    |
| --------------- | ------------------------------------------ | --------------------------------------------------------------- | --------------------------------------------------------------- |
| `deterministic` | service call, Zod-validated I/O            | crawl, pull GSC, refresh metrics, refresh audit, report render  | no model spend; step count only                                 |
| `bounded-llm`   | **one** model call, typed output, no tools | plannning, clustering, prioritisation, synthesis, brief writing | capped by `maxOutputTokens`; idempotency key makes retries free |
| `agentic`       | model + allowlisted tools, hard step cap   | Director only, and only in PLAN                                 | `maxSteps` ≤ 8, `maxUsd` per task, kill switch at every step    |

`agentic` is deliberately rare. The SAM Durable Object's own file records a recovery loop that _"burned ~$160/day of OpenRouter spend that never reached"_ metering. That is the failure this budget structure exists to prevent — the cap belongs on the task, not on the turn.

---

## 3. Shared state

Four new tables, five reused ones. Every new schema is written twice (D1 + Postgres) to satisfy `schema-parity.test.ts`.

### 3.1 New

```sql
agency_runs       id, project_id, objective, cycle_no, status, plan_version,
                  budget_usd, spent_usd, steps_used, started_at, next_run_at,
                  paused_reason, created_by
agency_tasks      id, run_id, agent, kind, depends_on (json), state, attempt,
                  idempotency_key (unique), input (json), output_ref,
                  steps, usd, error_code, started_at, finished_at
agency_findings   id, project_id, kind, fingerprint (unique per project),
                  severity, first_seen_run, last_seen_run, state,
                  evidence_ref, fixed_at, verified_at
agency_claims     id, run_id, task_id, text, evidence_kind, evidence_ref,
                  args_hash, confidence, verdict
agency_approvals  id, run_id, task_id, reason, requested_at, expires_at,
                  decided_at, decision, decided_by
```

`agency_findings` is the one piece of state no existing table provides. Audits are **snapshots** — `auditIssues` rows belong to one crawl and are replaced next crawl. An agency needs the through-line: _this issue was found on 3 Nov, fixed on 10 Nov, still absent on 17 Nov._ That lifecycle is what makes the Technical agent's work verifiable instead of decorative.

### 3.2 Reused

| Existing                                                                   | Used as                                                                        |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `project_context_sections` (`key`, `content`, `updatedBy: user\|sam\|mcp`) | shared brand/client memory every agent reads. Needs `agency` added to the enum |
| `project_competitors` (normalized host, upsert on `(project, domain)`)     | competitor registry, already deduplicated                                      |
| `audits` / `auditPages` / `auditIssues` / `auditLighthouseResults`         | raw evidence for Technical + QC                                                |
| `aiRuns` / `aiObservations` / `aiSources`                                  | AI-visibility evidence for Competitor                                          |
| rank tracking runs + snapshots                                             | rank evidence for Keyword                                                      |
| `reports` (has a **`skill`** column)                                       | client deliverable; `skill` records which playbook produced it                 |
| `data_refresh_claims` (`key`, `token`, `nextAttemptAt`)                    | the claim-before-work pattern the scheduler reuses                             |

### 3.3 Why tables rather than in-workflow state

Step output caps at ~1 MiB and is replayed on every retry. The audit code already hit this and moved the crawl frontier into `AuditScratchpad` (a Durable Object) precisely because step state could not hold it. Agent outputs — clusters, briefs, competitor tables — are the same shape of data. **A task returns an id; the payload lives in a table.**

---

## 4. Agent contract

One interface, nine implementations. Declarative, so policy is reviewable in one file per agent.

```ts
// src/server/agency/types.ts
export type AgentId =
  | "director"
  | "keyword"
  | "technical"
  | "competitor"
  | "content"
  | "backlink"
  | "local"
  | "analytics"
  | "quality";

export type TaskKind = /* see §7 */ string;

export interface AgentDefinition<I, O> {
  id: AgentId;
  mode: "deterministic" | "bounded-llm" | "agentic";

  /** MCP tool names this agent may touch. Asserted against tools/list at boot. */
  tools: readonly ToolName[];

  /** Services it calls. Imported, so a rename is a compile error. */
  services: readonly ServiceRef[];

  /** Prompt playbooks (L3). Only meaningful for llm modes. */
  skills: readonly SkillId[];

  input: z.ZodType<I>;
  output: z.ZodType<O>;

  /** Must pass before the task may start. Cheap, deterministic, no model. */
  preconditions: (ctx: TaskContext, i: I) => Promise<PreconditionResult>;

  /** What it costs before it runs. The planner needs this to build a budget. */
  estimate: (i: I) => { steps: number; usd: number; providerCalls: number };

  policy: AgentPolicy;
  quality: readonly QualityCheck<O>[];
}

export interface AgentPolicy {
  maxSteps: number;
  maxUsd: number; // hard ceiling for one task
  maxProviderCalls: number;
  retries: { paid: 0; read: number; llm: number };
  writesRequiringApproval: readonly ToolName[];
  /** false ⇒ the task is recorded as a recommendation and never executed */
  mayExecuteWrites: boolean;
  timeout: `${number} minutes`;
}
```

### 4.1 Preconditions return a reason, not a boolean

Modelled on the tool guards that already work well (`"Google Analytics is not connected for this project. Continue here: …"`). A blocked precondition must tell the Director **what would unblock it**, so the report can say "connect GA4" instead of "analytics failed".

```ts
type PreconditionResult =
  | { ok: true }
  | {
      ok: false;
      code:
        | "no_credential"
        | "not_configured"
        | "no_data"
        | "budget"
        | "approval";
      message: string;
      remediation?: string;
    };
```

### 4.2 Failure taxonomy

A task ends in exactly one of these. "Errored" is not a state.

| Outcome               | Meaning                                                        | Retried?                               |
| --------------------- | -------------------------------------------------------------- | -------------------------------------- |
| `done`                | output written, quality gates passed                           | —                                      |
| `done_degraded`       | output written, a non-critical input was missing (e.g. no GA4) | —                                      |
| `blocked`             | precondition failed; no work attempted                         | no — and it must not consume budget    |
| `failed_retryable`    | transient                                                      | yes, per policy                        |
| `failed_terminal`     | bad input, provider rejection                                  | no                                     |
| `rejected_by_quality` | output produced but QC refused it                              | once, with the QC reason in the prompt |
| `awaiting_approval`   | needs a human decision                                         | resumed by event                       |

`blocked` never consumes budget. This matters: a cycle where 6 of 9 agents are blocked by DataForSEO must be cheap and obvious, not silently expensive.

---

## 5. The cycle

```
OBSERVE ──► DIAGNOSE ──► PLAN ──► [APPROVE] ──► ACT ──► VERIFY ──► REPORT ──► LEARN
 (parallel)  (parallel)  (serial)   (event)    (parallel) (parallel)  (serial)  (serial)
```

Mapped onto Step 3's substrate: one `AgencyCycleWorkflow` with `pgStep` per task, `step.waitForEvent("approval")` for the gate, and a due-scan in the existing `*/5` cron using `claimDueAgencyRun` — the same `claimDueTracker` discipline (advance `next_run_at` before starting, so a failing client moves on instead of starving the rest).

Cadence: **weekly**, with `computeNextCheckAt` reused rather than a new scheduler.

---

## 6. The nine agents

Legend: **Autonomy** — A = runs unattended, B = needs budget guard, C = needs human approval. **Today** — what actually works at this moment.

### 6.1 SEO Director

The planner and the only agent that speaks for the agency to the client.

|          |                                                                                   |
| -------- | --------------------------------------------------------------------------------- |
| Mode     | `agentic` for PLAN (≤8 steps), `deterministic` for REPORT                         |
| Autonomy | B                                                                                 |
| Skills   | `seo-coach`, `seo-report`, `seo-project-setup`, `setup-openseo`                   |
| Today    | **partial** — can read everything, plan, and write a report with zero credentials |

**Tools:** `list_projects`, `get_project_context`, `update_project_context`, `list_site_audits`, `get_audit_status`, `get_rank_tracker`, `get_ai_visibility_tracker`, `list_reports`, `list_report_templates`, `save_report`, `get_report`, `set_report_sharing`, `whoami`, `estimate_rank_tracker_cost`, `estimate_ai_visibility_cost`

**Input:** `{ projectId, objective, priorRunId? }`
**Output:** `{ tasks: PlannedTask[], budgetUsd, narrative, approvalsRequested }`

**Contract.**

- Reads `project_context_sections` + open `agency_findings` + last run's outcomes.
- **Must** call `estimate_*` before proposing any paid task; a plan whose estimate exceeds `budget_usd` is rejected by its own precondition.
- Cannot execute writes. `mayExecuteWrites: false`. It may _request_ approval, never grant it.
- Every planned task must name a real `TaskKind` from the registry; free-form plans are refused. This is the guard against a model inventing work that has no executor.

**Quality checks:** every planned task has a declared `estimate`; total ≤ budget; no task whose kind is `blocked` by a missing precondition unless it is explicitly marked "enables next cycle"; the narrative contains no claim without a finding or task behind it.

**Policy:** `maxSteps 8`, `maxUsd 0.50`, `retries.llm 1`.

---

### 6.2 Keyword Research Agent

|          |                                                                                        |
| -------- | -------------------------------------------------------------------------------------- |
| Mode     | `deterministic` + `bounded-llm` (clustering/labelling only)                            |
| Autonomy | B (spends DataForSEO credits)                                                          |
| Skills   | `keyword-research`, `keyword-clustering`                                               |
| Today    | **blocked** — `research_keywords` / `get_keyword_metrics` fail on `DATAFORSEO_API_KEY` |

**Tools:** `research_keywords`, `get_keyword_metrics`, `get_domain_keyword_suggestions`, `get_suggested_keywords`, `get_ranked_keywords`, `get_serp_results`, `search_serp_locations`, `save_keywords`, `list_saved_keywords`, `remove_saved_keywords`, `create_rank_tracker`, `add_rank_tracking_keywords`, `estimate_rank_tracker_cost`, `run_rank_tracker`, `get_rank_tracker`, `get_rank_history`

**Services:** `KeywordResearchService` + `services/research/*` (already splits selection / serp / metrics / saved-keywords), `KeywordSuggestionService`, `RankTrackingService`, `RankTrackingKeywordService`

**Output:** `{ clusters: Cluster[], trackedKeywords: string[], gaps: KeywordGap[] }`

**The critical contract term:** `research_keywords` returns **HTTP 200 with `isError: false`** and `0 of 1 queries succeeded` inside the payload when DataForSEO is missing. This agent's precondition must therefore parse per-item status, not the transport flag:

```ts
// preconditions() — not optional
const res = await KeywordResearchService.research(...);
const failed = res.items.filter(i => i.status === "FAILED").length;
if (failed === res.items.length) return { ok: false, code: "no_credential",
  message: `${failed}/${res.items.length} queries failed`,
  remediation: "Set DATAFORSEO_API_KEY" };
```

Without this the agency logs "researched 50 keywords" having researched none — the single worst failure mode in the system.

**Quality:** every cluster has ≥2 members and a head term of 1–3 words; no cluster named with a brand term; no keyword saved that exceeded the budget estimate; cluster count within the planned bound.

---

### 6.3 Technical SEO Agent

**The only agent with a complete, working, free vertical slice today.**

|          |                                                                      |
| -------- | -------------------------------------------------------------------- |
| Mode     | `deterministic` (crawl), `bounded-llm` (prioritisation)              |
| Autonomy | A for crawl + diagnose; C for anything that touches the site         |
| Skills   | `seo-audit`, `verify-local-mcp`                                      |
| Today    | **works at $0** — verified: audit `71769a97-…` completed 28/28 pages |

**Tools:** `run_site_audit`, `get_audit_status`, `get_audit_issues`, `get_audit_pages`, `get_audit_lighthouse`, `list_site_audits`, `get_project_context`, `list_search_console_sites`, `get_search_console_performance`, `inspect_urls`, `submit_indexnow_urls`

**Services:** `AuditService`, `AuditResultsService`, `auditReconciler`, `GscService`, `IndexNowService`

**Output:** `{ auditId, findings: Finding[], priorities: Ranked[], recheckPlan }`

**Contract — the finding lifecycle:**

```
new finding        → agency_findings(state='open',   first_seen_run=N)
still present      → state='open', last_seen_run=N+1
absent on recheck  → state='fixed_pending_verification'
recheck after fix  → state='verified_fixed'  (requires a FRESH audit showing absence)
reappears          → state='regressed', regression counter += 1
```

`verified_fixed` requires a new crawl, not an assertion. The agent never marks its own work done — that is the QC agent's job (§6.9).

**Fingerprint:** `sha256(kind | normalized_url | selector)`. Stable across crawls, so the same issue on the same page is one finding, not 52 weekly duplicates.

**What it cannot do — stated plainly:** it can only **recommend** fixes. Applying a title-tag change requires write access to the client's site, which does not exist in this repo in any form. Recommendation-only is the honest scope until a CMS integration is chosen.

---

### 6.4 Competitor Intelligence Agent

|          |                                                                                            |
| -------- | ------------------------------------------------------------------------------------------ |
| Mode     | `deterministic` + `bounded-llm` (synthesis)                                                |
| Autonomy | B                                                                                          |
| Skills   | `competitor-analysis`, `competitive-landscape`                                             |
| Today    | **blocked** for the domain/backlink half; the AI-visibility half works but has no runs yet |

**Tools:** `get_domain_overview`, `get_domain_keyword_suggestions`, `get_ranked_keywords`, `find_serp_competitors`, `get_serp_results`, `get_backlinks_profile`, `get_backlinks_overview`, `explore_prompt`, `get_ai_visibility_results`, `get_ai_visibility_sources`, `get_ai_visibility_trend`, `research_ai_visibility_prompts`

**Services:** `DomainService`, `BacklinksService`, and three real functions already in `ai-search/services/`: `computeShareOfVoice`, `resolveCompetitorGroups`, `explorePrompt` (+ `deriveCitedSources`)

**Why this agent is different:** it has **two evidence sources that disagree by design** — classic search (DataForSEO) and AI answers (the `ai-search` feature). The output must keep them separate and never blend them into one "visibility" number. Share-of-voice from prompts and share-of-voice from SERPs are not the same metric.

**Output:** `{ competitors: CompetitorWithEvidence[], serpShare: Metric, aiShare: Metric, gaps: Gap[] }` — `serpShare` and `aiShare` are separate fields, always.

**Quality:** every competitor has a `sourceUrl` that came from a returned result (the repo already enforces this in `websiteResearch.ts`: _"sourceUrl copied exactly from a page returned by read_business_sites"_ — reuse that rule); no competitor added from a directory or publisher domain; `project_competitors` upsert, never duplicate rows.

---

### 6.5 Content and Publishing Agent

**The largest gap. Design it honestly, not optimistically.**

|          |                                                                                       |
| -------- | ------------------------------------------------------------------------------------- |
| Mode     | `agentic` for drafting (capped), `deterministic` for export                           |
| Autonomy | C — always                                                                            |
| Skills   | **none of the 28 apply.** Gap.                                                        |
| Today    | **partial** — can decide _what_ to write; cannot write it well, cannot publish at all |

**Tools:** `get_project_context`, `get_search_opportunities`, `get_google_analytics_organic_landing_pages`, `get_google_analytics_page_performance`, `get_keyword_metrics`, `get_serp_results`, `get_audit_issues`, `get_audit_pages`, `save_report`

**Services:** `GscService` + `SearchOpportunityService` (striking-distance queries — the best brief input in the repo), `Ga4ReportingService`, `ReportService`

**What exists:** opportunity discovery is genuinely good. `SearchOpportunityService` gives query → page → impressions → position, which is exactly how a brief should be chosen.

**What does not exist:**

1. **No publishing target.** No WordPress, no Shopify article API, no CMS, no webhook, no git-based content pipeline. The 15 SEO skills are research/audit skills — none writes an article. Publishing is not a configuration flag; it is an unbuilt integration.
2. **No content skills.** Would need new `SKILL.md` files (brief, outline, draft, edit) in `.agents/skills/`.
3. **No quality bar for prose.** Nothing in the repo can judge whether a draft is good.

**Design decision:** ship it as **brief generator + draft export**, and make the publish step a documented human action. Output is a structured artifact (markdown + metadata) written to `reports` or an R2 object, with the brief, the target query, and the evidence. The human publishes. That is a real, honest deliverable; "auto-publish to your blog" is not.

When a publish target is chosen (question for you, §11), the agent gains one `publish` task kind and nothing else changes.

**Quality:** brief names exactly one target query + one intent; outline sections each map to a subtopic present in the SERP; no invented statistics (every number cites `evidence_ref`); word count within ±20 % of the plan; brand voice read from `project_context_sections['writing_preferences']`.

---

### 6.6 Backlink Outreach Agent

|          |                                                   |
| -------- | ------------------------------------------------- |
| Mode     | `deterministic` (prospecting) + **human-sent**    |
| Autonomy | C — by design, not by limitation                  |
| Skills   | `link-prospecting`                                |
| Today    | **analysis only**, and blocked without DataForSEO |

**Tools:** `get_backlinks_profile`, `get_backlinks_overview`, `get_domain_overview`, `get_serp_results`, `get_project_context`, `list_projects`

**What exists:** backlink _analysis_ — profile, overview, referring domains.
**What does not exist:** contact discovery, email sending, CRM, suppression lists, reply tracking. Nothing.

**Design decision:** this agent produces a **prospect sheet** — domain, page, why it's a fit, suggested angle — and stops. A human sends. Three reasons this is the right call and not laziness:

1. There is no sending infrastructure, and building one means deliverability, SPF/DKIM, and a new failure surface.
2. Cold outreach carries legal obligations (CAN-SPAM in the US, GDPR/PECR in the EU) that a model cannot be trusted to self-enforce.
3. Backlink outreach is the highest-reputation-risk action in SEO. One bad automated email costs more than a year of link value.

**Policy:** `mayExecuteWrites: false`. **Hard rule:** never contact the same domain twice within 90 days, enforced by a `(project, domain)` uniqueness check against `agency_claims`, not by prompt text. Never fabricate a prior relationship. Never claim a link exists that the profile does not show.

---

### 6.7 Local SEO Agent

|          |                                                                           |
| -------- | ------------------------------------------------------------------------- |
| Mode     | `deterministic` + `bounded-llm`                                           |
| Autonomy | B                                                                         |
| Skills   | `local-seo`                                                               |
| Today    | **blocked** — needs DataForSEO _and_ a Google Business Profile connection |

**Tools:** `search_local_businesses`, `list_business_categories`, `get_business_profile`, `get_business_reviews`, `get_business_updates`, `get_google_business_questions`, `get_local_rank_grid`, `get_local_serp_results`, `get_serp_results`, `get_keyword_metrics`

**Services:** `LocalSeoService`, `GoogleMapsService`, `localSeoCollection`, and `LocalRankWorkflow` for the grid (already batches 6 searches per step because a Worker holds 6 outbound connections — reuse, don't re-tune)

**Only runs when** `project_context` says the client has a physical location or service area. A plan that runs a local grid for a pure-SaaS client is a planning bug, so the precondition is a context check, not a config flag.

**Output:** `{ grid: RankPoint[], reviewThemes: Theme[], unansweredQuestions: Question[], napConsistency: Check }`

**Quality:** grid point count matches the plan; every rank point carries coordinates + device; review themes are clustered from actual review text with counts (never one review generalised to "customers say"); no review text reproduced verbatim beyond the quote length limit.

---

### 6.8 Analytics Agent

|          |                                                        |
| -------- | ------------------------------------------------------ |
| Mode     | `deterministic` — **no model at all**                  |
| Autonomy | A                                                      |
| Skills   | _(none)_                                               |
| Today    | **needs free Google OAuth**; zero spend once connected |

**Tools:** `list_google_analytics_properties`, `set_google_analytics_property`, `get_google_analytics_organic_overview`, `get_google_analytics_organic_landing_pages`, `get_google_analytics_page_performance`, `get_google_analytics_traffic_acquisition`, `get_google_analytics_audience_breakdown`, `get_google_analytics_key_events`, `get_google_analytics_ecommerce_performance`, `get_google_analytics_site_search`, `get_google_analytics_measurement_health`, `list_search_console_sites`, `set_search_console_site`, `get_search_console_performance`, `get_search_opportunities`, `inspect_urls`

**Services:** `Ga4Service`, `Ga4ReportingService`, `Ga4MeasurementHealthService`, `GscService`, `SearchOpportunityService`

**Why no LLM:** every output is a number with a defined comparison. Introducing a model here would let it round, summarise, or reinterpret a metric — the one thing an analytics agent must never do.

**Output:** `{ period, organicSessions, clicks, impressions, ctr, position, deltas, topMovers[], measurementHealth }` — numbers only, deltas computed by code.

**Quality:** every metric carries its window and comparison window; no delta without a matching prior window (a 7-day window compared to a partial 7-day window is a fabricated trend); API errors surface as `blocked`, never as zero.

**Consequence for planning:** this is the only agent that can prove whether the cycle worked. Without it, the agency reports activity, not outcome.

---

### 6.9 Quality Controller Agent

The gate. Not a peer — a **blocker**. Every task's output passes through it before `done`.

|          |                                                                    |
| -------- | ------------------------------------------------------------------ |
| Mode     | `deterministic` validators; `bounded-llm` only for prose judgement |
| Autonomy | A                                                                  |
| Skills   | _(none — rules, not prompts)_                                      |
| Today    | **buildable at $0** — pure logic over existing data                |

**Tools:** read-only across the registry. Write scope is exactly one table: `agency_claims.verdict`.

**Five gates, cheapest first:**

| Gate                | Checks                                                                                                                                     | Fails when                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| **L1 schema**       | output matches the agent's `z.ZodType`                                                                                                     | malformed                                                                                         |
| **L2 evidence**     | every claim has `(agent, tool, args_hash, output_ref, fetched_at)`                                                                         | claim without evidence                                                                            |
| **L3 truthfulness** | re-reads the cited source                                                                                                                  | source is empty, or per-item status shows `0 of N succeeded` — **the Step 2 hazard, caught here** |
| **L4 SEO validity** | deterministic rules: title 30–60 chars, exactly one H1, no duplicate meta, brief covers the target intent, keyword present but not stuffed | a rule violated                                                                                   |
| **L5 judgement**    | LLM critic with a written rubric, content only                                                                                             | flags, never auto-approves                                                                        |

**L3 is the reason this agent exists.** Every other agent can be wrong in a way that looks like success. QC is the only place that compares an assertion to a fresh read.

**Policy:** cannot approve its own work; cannot approve anything it did not see evidence for; a `rejected_by_quality` verdict sends the task back **once** with the reason attached, then fails it. `maxUsd 0.20` per run.

---

## 7. Task kinds and dependencies

Dependencies are declared **by task kind**, not chosen by the planner. The Director selects from this graph; it cannot invent an edge. That is what stops a model from scheduling a report before any evidence exists.

| Kind                       | Agent      | Mode  | Requires                                  |
| -------------------------- | ---------- | ----- | ----------------------------------------- |
| `data.gsc_snapshot`        | analytics  | det   | —                                         |
| `data.ga4_snapshot`        | analytics  | det   | —                                         |
| `data.rank_snapshot`       | keyword    | det   | —                                         |
| `data.audit_run`           | technical  | det   | —                                         |
| `data.competitor_snapshot` | competitor | det   | —                                         |
| `data.ai_visibility`       | competitor | det   | —                                         |
| `data.local_grid`          | local      | det   | —                                         |
| `diag.technical_findings`  | technical  | det   | `data.audit_run`                          |
| `diag.content_gaps`        | content    | llm   | `data.gsc_snapshot`                       |
| `diag.keyword_gaps`        | keyword    | det   | `data.rank_snapshot`, `data.gsc_snapshot` |
| `diag.competitor_gaps`     | competitor | llm   | `data.competitor_snapshot`                |
| `diag.local_gaps`          | local      | det   | `data.local_grid`                         |
| `plan.cycle`               | director   | llm   | all `diag.*`                              |
| `approval.gate`            | —          | event | `plan.cycle`                              |
| `act.technical_fixes`      | technical  | det   | `approval.gate`                           |
| `act.content_briefs`       | content    | llm   | `approval.gate`                           |
| `act.keyword_tracking`     | keyword    | det   | `approval.gate`                           |
| `act.link_prospects`       | backlink   | det   | `approval.gate`                           |
| `act.local_actions`        | local      | det   | `approval.gate`                           |
| `verify.audit_recheck`     | technical  | det   | `act.technical_fixes`                     |
| `verify.findings_closed`   | quality    | det   | `verify.audit_recheck`                    |
| `verify.claims_grounded`   | quality    | det   | all `act.*`                               |
| `report.client`            | director   | det   | all `verify.*`                            |
| `learn.outcomes`           | analytics  | det   | `report.client`                           |

Two properties worth naming:

- **Parallelism is wide at OBSERVE/DIAGNOSE/ACT, serial only at PLAN/REPORT.** One weekly cycle is roughly 40–120 steps — nowhere near the 3,000/day free allowance.
- **A blocked branch degrades, it doesn't fail the cycle.** No DataForSEO ⇒ `data.competitor_snapshot` returns `blocked`, `diag.competitor_gaps` is skipped, the report says "competitor analysis unavailable: DataForSEO not configured". The cycle still produces a technical report.

---

## 8. Execution policies (global)

| #   | Policy                        | Rule                                                                                                                                                                      |
| --- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | **Spend ceiling**             | task `maxUsd` < run `budget_usd` < monthly cap. Checked **before** the provider call, not after                                                                           |
| P2  | **Write gate**                | the 18 write/destructive tools are denied by default. Only an `approval` event unlocks them, scoped to one task                                                           |
| P3  | **Idempotency**               | `idempotency_key = sha256(runId \| kind \| targetId \| inputHash)`, unique index. Re-running a task returns the stored output                                             |
| P4  | **Retries mirror cost**       | paid provider calls: **0** retries (the `LIGHTHOUSE_FETCH_STEP` precedent); free reads: 3, exponential; LLM: 1 — a second model call is a _different_ output, not a retry |
| P5  | **Concurrency**               | ≤6 outbound connections per step (Worker limit). Paid provider calls serialised per provider                                                                              |
| P6  | **Kill switch**               | `agency_runs.status = 'paused'` checked at every step boundary; a paused run finishes its current step and stops                                                          |
| P7  | **No claim without evidence** | enforced at write time on `agency_claims`, not in prompt text                                                                                                             |
| P8  | **Step accounting**           | every task declares its step count in `estimate`; the planner cannot exceed the daily allowance                                                                           |
| P9  | **No agent messaging**        | agents communicate only through tables                                                                                                                                    |
| P10 | **Irreversibility is human**  | publishing, sending, deleting, and anything touching the client's site                                                                                                    |

---

## 9. Quality gates

```
task output ──► L1 schema ──► L2 evidence ──► L3 truthfulness ──► L4 domain rules ──► L5 judgement ──► done
                   │             │               │                    │                   │
                   └─────────────┴───────────────┴────────────────────┴───────────────────┴──► rejected_by_quality
```

Two rules that make the gate real rather than decorative:

1. **A finding only becomes `verified_fixed` after a fresh crawl shows it absent.** Not "the agent said it fixed it."
2. **A claim is only `grounded` if the cited output was non-empty and its per-item status was success.** This is where `0 of 1 queries succeeded` gets caught.

---

## 10. What actually runs today

Honest tiering — this is the whole picture at $0:

| Tier                       | Agents                                                                     | Status                                                           |
| -------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| **Works now**              | Technical SEO, Quality Controller, SEO Director (report + plan)            | full vertical slice; the audit engine is verified at 28/28 pages |
| **Free, unconfigured**     | Analytics                                                                  | needs a Google OAuth app (free) — unlocks 11 tools               |
| **Paid provider required** | Keyword Research, Competitor Intelligence, Local SEO, Backlink (analysis)  | `DATAFORSEO_API_KEY`; 8 tools hard-blocked                       |
| **Needs new capability**   | Content & Publishing (publish target + content skills), Backlink (sending) | unbuilt                                                          |

So the first shipping agency is **3 agents and one report**, and that is genuinely useful: weekly crawl, findings with a lifecycle, verified fixes, a client report, and an honest list of what could not be checked.

---

## 11. Build order

| Phase | Deliverable                                                | Credentials         | Risk                                     |
| ----- | ---------------------------------------------------------- | ------------------- | ---------------------------------------- |
| **A** | schema + `AgencyCycleWorkflow` + Technical + QC + Director | none                | low — all primitives proven              |
| **B** | Analytics agent → GSC/GA4 into the report                  | Google OAuth (free) | low                                      |
| **C** | Keyword + Competitor + Local                               | DataForSEO (paid)   | medium — spend control is the whole risk |
| **D** | Content briefs + export                                    | none for briefs     | medium — new skills, no publish target   |
| **E** | Backlink prospect sheets                                   | DataForSEO          | low — human-sent by design               |

Phase A is the honest MVP and the only one that needs no new credentials.

---

## 12. Decisions I need from you

1. **Publish target for the Content agent.** No integration exists. Options: (a) markdown export only, human publishes; (b) WordPress REST; (c) Shopify articles; (d) webhook to your own pipeline. This changes Phase D.
2. **Single-tenant or multi-client?** Single-tenant simplifies approvals and budget to one site. Multi-client changes the schema, the approval UX, and the monthly cap.
3. **DataForSEO: go or free-substitute?** ~$50 prepaid minimum. Without it, 4 of 9 agents stay blocked. The free substitute (manual exports, GSC-only) changes what the product is.
4. **Technical fixes: recommend or apply?** Applying requires write access to the client's site, which does not exist. Recommendation-only is the default and the honest scope.
5. **Approval surface:** the existing web UI at `localhost:3001`, or a CLI/file-based approval?
