# Orchestration Decision

**Status:** Decided, 2026-11-19
**Decision:** **Build on the existing Cloudflare Workflows + Durable Objects stack. Do not add Temporal or LangGraph.**
**Full evaluation:** `docs/agency/STEP3-ORCHESTRATION-EVALUATION.md`

---

## 1. Context

The autonomous agency needs durable, resumable, scheduled multi-step runs with retries, a human-approval pause and a budget ceiling. The question was whether OpenSEO's own orchestration can carry that, or whether a dedicated engine is needed.

## 2. What already exists (measured, and observed running)

| Primitive | In the repo |
| --- | --- |
| Durable workflows | 4: `SiteAuditWorkflow`, `RankCheckWorkflow`, `AiVisibilityWorkflow`, `LocalRankWorkflow`, all started through `src/server/lib/startWorkflow.ts` |
| Durable Objects | 3: `AuditScratchpad` (crawl frontier), `SamChatAgent` (in-app LLM agent), `OnboardingChatAgent` (legacy) |
| Scheduler | cron `*/5 * * * *` (watchdog → rank checks → AI visibility → agency sweep) and `17 3 * * *` |
| Retries | per-step budgets; no retries on paid steps; create-time retry with existence check; reconciliation reads; dead-run watchdog |
| State | engine checkpoints every `step.do`; domain state lives in D1/Postgres tables (dual schema, parity-tested) |
| Admission control | optimistic claim-before-work (`claimDueTracker`, `data_refresh_claims`), per-tick budgets |
| Isolation | separate audit worker `open-seo-audit` for heavy crawls |

Runtime proof: a real crawl of `text-humanize.com` completed **28/28 pages** through this machinery on the local instance with no paid keys.

## 3. Options

| Criterion | Extend Workflows | Temporal | LangGraph |
| --- | --- | --- | --- |
| Existing 4 pipelines | already done | must be rewritten | n/a, not a workflow engine |
| Cost at $0 | free tier 3,000 steps/day; $5/mo for 500k steps | self-host a cluster + Postgres, or pay for Temporal Cloud | library is free, but you still need durability under it |
| Ops burden | none, same deploy | a stateful cluster to run | build durability yourself |
| Fits the `celld` Docker self-host | yes, it *is* that runtime | no, it is a second runtime | no durability |
| Human-in-loop | `step.waitForEvent` (wired, unused) | signals | interrupt nodes |
| LLM graph ergonomics | manual | manual | best |
| Risk to working code | none | rewrite ~1,600 L of audit workflow + 3 others | none |

## 4. Decision and reasons

**Extend.** Durability, retries, long timers, replay and dead-run repair are already built, tested and observed working. What's missing is the **agent layer** on top: a persisted objective, a revisable plan, model calls as checkpointed steps, an approval pause and a cross-feature budget. Each of those maps onto a primitive the repo already uses.

- **Temporal**: rejected. Its benefits are things this stack already has. Adopting it means rewriting four working workflows and running a cluster, and it conflicts with the `celld` self-host path (spec 0018 already made the same call for background work).
- **LangGraph**: rejected as the orchestrator. It has no durable execution of its own. It could be acceptable *inside* one workflow step later, if agent logic becomes genuinely graph-shaped and model-driven.

## 5. Consequences

**Positive**
- Agent tasks call the same service functions the MCP tools call, so there is no second action layer.
- The approval pause (`waitForEvent`) costs no CPU and needs no polling.
- Budget enforcement reuses the existing credit hold/settle shape.
- State stays in tables, using the existing dual-schema pattern.

**Negative / limits to design around**

| Limit | Value | Rule it creates |
| --- | --- | --- |
| Free-tier steps | 3,000/day, shared with audits and rank checks | ~100 steps per weekly cycle ⇒ ~30 client cycles/day |
| Step output | ~1 MiB | return an id, store payloads in a table |
| Outbound connections per step | 6 | batch provider calls ≤6 per step |
| Worker memory | 128 MB | keep long LLM context out of step state |
| Silent partial failure | `isError: false` with `0 of N succeeded` | verifiers must parse per-item status |
| `local_noauth` | no auth on `:3001` | bind to loopback only |

## 6. What has been built under this decision

Phase 1 vertical slice (see `PHASE1_TEST_REPORT.md`): `src/server/agency/` (Director, Audit Specialist, Quality Controller, orchestrator, repository, runtime), four agency tables in both dialects, four MCP tools, and an agency sweep in the existing 5-minute cron. It is deterministic, with no LLM.

The slice deliberately runs as a **cron-driven tick loop over tables**, not yet as an `AgencyCycleWorkflow`. Each tick advances exactly one task, and polling has no lost-wakeup failure mode. Moving to a Workflow class with `waitForEvent` is a roadmap item (Phase 2), not a requirement.

## 7. Revisit this decision if any of these become true

1. One client cycle legitimately needs more than **25,000 steps**.
2. Volume stays above **500,000 steps/month** after batching.
3. The agency needs **cross-workflow transactions** (sagas or compensation).
4. The product must run **outside Cloudflare/`celld`**.
5. Ops needs **step-level lineage** across hundreds of concurrent runs, beyond what tables + logs provide.
