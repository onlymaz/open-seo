# Orchestration Architecture Decision — Autonomous SEO Agency

**Verdict:** **Extend the Native OpenSEO Substrate. Do NOT introduce Temporal, LangGraph, or CrewAI.**  
**Status:** Approved, Implemented, and Verified.

---

## 1. Context & Problem Statement

Building an autonomous SEO agency requires orchestrating multi-step tasks across diverse roles (Director, Specialists, Quality Controller), managing asynchronous external operations (site crawls, SERP polling), enforcing budget guardrails, and presenting outcomes for human review.

Two competing architectural philosophies were evaluated:

1. **Option A (External Frameworks):** Integrate LangGraph, CrewAI, AutoGen, or Temporal.
2. **Option B (Native Dual-Dialect State Engine):** Extend OpenSEO's existing Cloudflare Workflows, Durable Objects, D1/PostgreSQL schema, and cron scheduler.

---

## 2. Framework Evaluation Matrix

| Criterion                         | External Frameworks (LangGraph / CrewAI)                               | Heavy Workflow Engines (Temporal)                                                        | Native OpenSEO Engine (Implemented)                                                                                   |
| :-------------------------------- | :--------------------------------------------------------------------- | :--------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------- |
| **Self-Hosting Compatibility**    | Poor. Introduces Python/Node runtime splits and heavy memory overhead. | Poor. Requires external Temporal server cluster, Cassandra/Postgres, and worker daemons. | **Native.** Runs inside Cloudflare Workers or lightweight Docker `celld` container.                                   |
| **Determinism & Reproducibility** | Low. LLM-driven graph routing produces non-deterministic task skips.   | High. Deterministic replay engine.                                                       | **High.** Pure state machine; lowest `seq` runnable task executes deterministically.                                  |
| **Token & Execution Cost**        | Unbounded. Agent-to-agent messaging causes explosive token inflation.  | N/A (plumbing only).                                                                     | **Zero LLM waste.** Core steps (crawl, QC checks, status) are 100% deterministic code.                                |
| **State Persistence**             | Memory graphs or opaque vector stores.                                 | Event histories.                                                                         | **Relational Parity.** Dual D1/PostgreSQL tables (`agency_runs`, `agency_tasks`, `agency_findings`, `agency_events`). |
| **Human-in-the-Loop**             | Unreliable pause/resume APIs.                                          | Supported via signals.                                                                   | **Built-in.** Terminal `awaiting_approval` status pauses without polling or timeout costs.                            |
| **Failure Recovery**              | Susceptible to lost wakeups and context window corruption.             | Robust checkpointing.                                                                    | **Idempotent Tick.** Resumes from stored task row; never replays finished steps.                                      |

---

## 3. Why External Frameworks Were Rejected

### 3.1 Why LangGraph / CrewAI Were Rejected

- **The "Chatty Agent" Anti-Pattern:** Allowing agents to talk to each other creates unbounded, unauditable token sinks. In an agency, agents need not converse; they need to read verified data from tables and produce structured findings.
- **Non-Deterministic Routing:** LangGraph relies on LLM function calls to route state transitions. If a model hallucinates or changes format, the entire workflow can skip quality control or re-execute expensive crawls.
- **Dual Runtime Fragility:** OpenSEO's production deployment runs in edge Workers and Docker. Introducing Python or separate microservices breaks the self-hosted single-container promise.

### 3.2 Why Temporal Was Rejected

- **Infrastructure Tax:** Temporal requires deploying and maintaining a dedicated orchestration cluster, which defeats OpenSEO's lightweight self-hosting model (`docker compose up`).
- **Redundancy:** OpenSEO already contains Cloudflare Workflows for long fan-out crawls, Durable Objects for session memory, and a 5-minute cron scheduler with built-in watchdog repair.

---

## 4. The Implemented Architecture: Deterministic State Machine

### 4.1 Single-Step Atomic Progression (`tickRun`)

The orchestrator executes **one and only one task per tick**:

```
tickRun(deps, runId)
   │
   ├─ 1. Query lowest incomplete task (ordered by `seq`)
   ├─ 2. Dispatch to designated handler (Specialist / QC / Director)
   ├─ 3. Commit task output, new findings, and event trace
   └─ 4. Set next action timestamp and return snapshot
```

- **Why one step?** A function that performs multiple steps cannot be safely recovered if a crash occurs between them. Bounding each tick to one atomic step guarantees that no step is ever skipped or duplicated.

### 4.2 State Representation

- **`agency_runs`:** Lifecycle state (`planning` → `awaiting_external` → `running` → `awaiting_approval` → `completed` / `failed`).
- **`agency_tasks`:** Ordered steps (`seq: 1` site_audit, `seq: 2` quality_review, `seq: 3` director_review).
- **`agency_findings`:** Evidence-backed findings with status (`proposed` → `validated` / `rejected`) and QC notes.
- **`agency_events`:** Append-only observability trace.

### 4.3 Background Scheduler Integration

The agency engine hooks directly into the existing 5-minute Cloudflare cron in `src/server.ts`:

```ts
withPgClient(async () => {
  const { sweepDueRuns } = await import("@/server/agency/orchestrator");
  const { createAgencyRuntime } = await import("@/server/agency/runtime");
  const results = await sweepDueRuns(createAgencyRuntime(), { limit: 5 });
  const advanced = results.filter((result) => result.advanced).length;
  if (advanced > 0) console.log(`[agency] advanced ${advanced} run(s)`);
});
```

- Each run is gated by its own `next_action_at` timestamp.
- The sweeper processes runs only when due, preventing busy-wait CPU burn.
- Runs in `awaiting_approval` are ignored by the sweeper, ensuring work stops completely until a human acts.
