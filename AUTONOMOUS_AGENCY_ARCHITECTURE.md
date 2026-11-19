# Autonomous Agency Architecture

**Status:** Target design + Phase 1 implemented (2026-11-19)
**Full design:** `docs/agency/STEP4-AGENT-DESIGN.md` · **Built slice:** `docs/agency/STEP6-VERTICAL-SLICE.md`
**Runs on:** the existing Workflows/cron stack, see `ORCHESTRATION_DECISION.md`

---

## 1. Principles

1. **Agents run services, not tools.** L1 services (`src/server/features/*/services`) do the work. L2 MCP tools are thin adapters over the same functions. L3 skills are prompts, loaded only where a model reasons. One code path, two entry points (agency runtime and MCP clients).
2. **No agent-to-agent chat.** Agents read and write shared tables. There is no message bus.
3. **LLMs only where judgement is needed.** Each task declares a mode: `deterministic` (no model), `bounded-llm` (one call, typed output), or `agentic` (Director's PLAN only, ≤8 steps, `maxUsd` cap).
4. **Nothing irreversible without a human.** Publishing, sending, deleting and anything that touches a client's site needs approval. The repo has **no write path to client websites** (no CMS/FTP/Shopify/WordPress client), so technical fixes are recommendations.
5. **Every claim has evidence.** A claim without a stored tool output behind it is rejected at write time.

```
┌──────────────────────────────────────────────────────────────┐
│ L3  Skills (.agents/skills/*/SKILL.md) — LLM-backed agents   │
├──────────────────────────────────────────────────────────────┤
│ L2  MCP tools (src/server/mcp/tools) — 90 advertised         │
├──────────────────────────────────────────────────────────────┤
│ L1  Services (src/server/features/*/services) — real work    │
└──────────────────────────────────────────────────────────────┘
```

---

## 2. The cycle

```
OBSERVE ─► DIAGNOSE ─► PLAN ─► [APPROVE] ─► ACT ─► VERIFY ─► REPORT ─► LEARN
parallel   parallel    serial   event       parallel parallel serial   serial
```

Cadence: weekly per client, scheduled with the existing `computeNextCheckAt` + claim-before-work pattern. A blocked branch (for example, no DataForSEO) **degrades** the cycle instead of failing it, and the report states what couldn't be checked.

Task kinds and their dependencies are a fixed graph (`data.*` → `diag.*` → `plan.cycle` → `approval.gate` → `act.*` → `verify.*` → `report.client` → `learn.outcomes`). The Director picks from it and cannot invent new edges. One cycle is about 40–120 steps.

---

## 3. The nine agents

| Agent | Mode | Autonomy | Status at $0 today |
| --- | --- | --- | --- |
| **SEO Director**: plans, reports, the only client-facing voice | agentic (PLAN) / deterministic (REPORT) | B, budget guard | **Built (Phase 1)**: plan + summary, deterministic |
| **Technical SEO** (Audit Specialist): crawl, findings, recheck | deterministic + bounded-llm | A for crawl; C for site changes | **Built (Phase 1)**: crawl verified live |
| **Quality Controller**: blocks bad output | deterministic (+ LLM critic for prose) | A | **Built (Phase 1)**: evidence checks |
| **Analytics**: GSC/GA4 numbers, no model | deterministic | A | Needs Google OAuth (free) |
| **Keyword Research** | deterministic + bounded-llm | B | Blocked: DataForSEO |
| **Competitor Intelligence**: SERP share and AI share kept separate | deterministic + bounded-llm | B | Blocked: DataForSEO (AI-visibility reads work) |
| **Local SEO**: runs only for clients with a physical location | deterministic + bounded-llm | B | Blocked: DataForSEO + GBP |
| **Content & Publishing**: brief + draft export, human publishes | agentic (capped) | C always | Not built: no content skills, no publish target |
| **Backlink Outreach**: prospect sheet, human sends | deterministic | C by design | Blocked: DataForSEO; no sending infrastructure (on purpose) |

Autonomy: **A** unattended · **B** needs budget guard · **C** needs human approval.

### Skill → agent map

| Agent | Skills |
| --- | --- |
| Director | `seo-coach`, `seo-report`, `seo-project-setup`, `setup-openseo` |
| Technical | `seo-audit`, `verify-local-mcp` |
| Keyword | `keyword-research`, `keyword-clustering` |
| Competitor | `competitor-analysis`, `competitive-landscape` (+ `ai-prompt-research`, `ai-visibility-audit`) |
| Local | `local-seo` |
| Backlink | `link-prospecting` |
| Content | none exist (gap) |
| Analytics, QC | none (rules, not prompts) |

---

## 4. Agent contract

```ts
interface AgentDefinition<I, O> {
  id: AgentId;
  mode: "deterministic" | "bounded-llm" | "agentic";
  tools: readonly ToolName[];     // asserted against tools/list at boot
  services: readonly ServiceRef[];
  skills: readonly SkillId[];
  input: z.ZodType<I>;  output: z.ZodType<O>;
  preconditions(ctx, i): Promise<{ ok: true } | { ok: false; code; message; remediation? }>;
  estimate(i): { steps; usd; providerCalls };
  policy: { maxSteps; maxUsd; maxProviderCalls; retries: { paid: 0; read; llm };
            writesRequiringApproval; mayExecuteWrites; timeout };
  quality: readonly QualityCheck<O>[];
}
```

Task outcomes: `done` · `done_degraded` · `blocked` (never costs budget) · `failed_retryable` · `failed_terminal` · `rejected_by_quality` (one retry, with the reason) · `awaiting_approval`.

---

## 5. State

### Built in Phase 1 (both dialects, parity-tested)

| Table | Holds |
| --- | --- |
| `agency_runs` | objective, target URL, status, stage, `next_action_kind` / `next_action_at`, `summary_json`, errors |
| `agency_tasks` | ordered by `seq`; `provider_ref` = audit id |
| `agency_findings` | severity, title, `evidence_json`, `proposed` → `validated` / `rejected`, `qc_note` |
| `agency_events` | append-only trace |

Run status: `planning` → `awaiting_external` → `running` → `awaiting_approval`, with terminals `completed` / `failed`. The cron never sweeps `awaiting_approval`.

### Target design adds

- `agency_claims`: each statement, with tool, `args_hash`, `output_ref` and verdict.
- `agency_approvals`: who decided what, and when.
- A finding **lifecycle** across crawls: `open` → `fixed_pending_verification` → `verified_fixed` (only after a fresh crawl) / `regressed`, with fingerprint `sha256(kind | url | selector)`.
- Budget columns (`budget_usd`, `spent_usd`, `steps_used`) and idempotency keys on tasks.

### Reused existing tables

`project_context_sections` (client memory), `project_competitors`, `audits` / `auditIssues` / `auditPages` / `auditLighthouseResults`, AI-visibility runs, rank snapshots, `reports` (has a `skill` column), `data_refresh_claims`.

---

## 6. Quality gates (Quality Controller)

```
output ─► L1 schema ─► L2 evidence ─► L3 truthfulness ─► L4 SEO rules ─► L5 LLM critic ─► done
                                                                  any failure ─► rejected_by_quality
```

**L3 is the key gate.** It re-reads the cited source and rejects empty output or `0 of N succeeded`, which catches the silent-failure hazard from the capability audit. The L5 critic can only flag; it never approves.

Phase 1 implements L1–L3 for audit findings: the evidence parses, the audit id matches, count ≥ 1, sample URLs are on the target host, the severity is known, and a failed crawl lowers the verdict to `warn`.

---

## 7. Global policies

| # | Policy |
| --- | --- |
| P1 | Spend ceiling: task `maxUsd` < run budget < monthly cap, checked **before** the provider call |
| P2 | The 18 write/destructive MCP tools are denied by default; an approval unlocks one task |
| P3 | Idempotency key `sha256(runId \| kind \| targetId \| inputHash)`, unique |
| P4 | Retries match cost: paid calls 0, free reads 3, LLM 1 |
| P5 | ≤6 outbound connections per step; paid calls serialised per provider |
| P6 | Kill switch: `status = 'paused'` checked at every step boundary |
| P7 | No claim without evidence, enforced at write time |
| P8 | Step accounting against the 3,000 steps/day free tier |
| P9 | Agents communicate only through tables |
| P10 | Irreversible actions are human-only |

---

## 8. Phase 1 code map

| Role | File |
| --- | --- |
| Director | `src/server/agency/director.ts` |
| Audit Specialist | `src/server/agency/audit-specialist.ts` |
| Quality Controller | `src/server/agency/quality.ts` |
| Orchestrator (`tickRun`, `sweepDueRuns`, `runObjective`) | `src/server/agency/orchestrator.ts` |
| Store | `src/server/agency/repository.ts` |
| Live wiring | `src/server/agency/runtime.ts` |
| Schema | `src/db/agency.schema.ts`, `src/db/pg/agency.schema.ts`, migrations `drizzle/sqlite/0072_*`, `drizzle/pg/0050_*` |
| MCP tools | `src/server/mcp/tools/agency-tools.ts`: `agency_start_run`, `agency_tick_run`, `agency_get_run`, `agency_list_runs` |
| Scheduler | `sweepDueRuns(limit: 5)` in the 5-minute cron, `src/server.ts` |
| Boundary guard | `src/server/agency/boundaries.test.ts`: no email, billing, referrals, telemetry, `fetch(` or `process.env` in the core |

---

## 9. Open decisions (owner: you)

1. **Publish target** for Content: markdown export only / WordPress REST / Shopify articles / webhook.
2. **Single-tenant or multi-client.**
3. **DataForSEO**: pay (about $50 minimum prepaid; unblocks 4 agents) or stay free (GSC-only).
4. **Technical fixes**: recommend only (current) or build site write access.
5. **Approval surface**: web UI on `localhost:3001`, or CLI/file.
