# Autonomous Agency Architecture — OpenSEO

**Architecture Version:** 1.0.0 (Phase 1 Implemented)  
**Package / Namespace:** `src/server/agency/`  
**Status:** In Production, Dual-Dialect Verified, and Integrated with MCP Server.

---

## 1. Architectural Philosophy

The OpenSEO Autonomous Agency is designed around five core principles:

1. **Deterministic Core:** Routing, task progression, data harvesting, and evidence verification are deterministic code paths, not stochastic LLM chains.
2. **Three-Layer Reuse:** An agent’s public MCP tools (L2) and its execution logic (L1) always resolve to the exact same underlying service. Skills (L3) provide prompt templates only when human-readable prose is required.
3. **No Direct Agent-to-Agent Messaging:** Agents never chat with each other. Communication occurs exclusively through relational state tables (`agency_runs`, `agency_tasks`, `agency_findings`).
4. **Evidence-Backed Findings:** Every issue surfaced by a specialist must carry structured, verifiable evidence (audit ID, affected URLs, count, and severity) before reaching the client.
5. **Human-in-the-Loop Safeguard:** The workflow autonomously stops short of publishing, messaging, or making irreversible changes. All execution halts at `awaiting_approval`.

---

## 2. Layered Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│ L3  Prompt Skills (.agents/skills/*/SKILL.md)                   │
│     Natural language playbooks for LLM generation & reporting   │
├─────────────────────────────────────────────────────────────────┤
│ L2  MCP Tools (src/server/mcp/tools/agency-tools.ts)            │
│     agency_start_run, agency_tick_run, agency_get_run, etc.     │
├─────────────────────────────────────────────────────────────────┤
│ L1  Core Agency Runtime & Services (src/server/agency/)         │
│     Director, Audit Specialist, Quality Controller, Orchestrator│
├─────────────────────────────────────────────────────────────────┤
│ L0  Storage & State Layer (D1 SQLite & PostgreSQL)              │
│     agency_runs, agency_tasks, agency_findings, agency_events   │
└─────────────────────────────────────────────────────────────────┘
```

---

## 3. Agent Roles & Responsibilities

| Role                   | Implementation        | Responsibilities                                                                                                                                            | Constraints & Prohibitions                                                                                                            |
| :--------------------- | :-------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------ |
| **SEO Director**       | `director.ts`         | Validates objectives and URLs; generates the sequential task plan; compiles validated findings into executive summaries; sets final verdict.                | Does not crawl websites; does not perform raw data extraction; cannot bypass Quality Controller verdicts.                             |
| **Audit Specialist**   | `audit-specialist.ts` | Invokes the underlying OpenSEO `AuditService.startAudit`; monitors crawl progress; harvests issue groups and sample URLs into structured proposed findings. | Does not judge evidence trustworthiness; cannot approve findings; does not communicate with external clients.                         |
| **Quality Controller** | `quality.ts`          | Validates proposed findings against the audit records; checks evidence schema, audit ID parity, URL domain match, positive counts, and crawl completion.    | Does not judge SEO strategic priority; never modifies finding content; rejected findings are marked `rejected` and kept with reasons. |
| **Orchestrator**       | `orchestrator.ts`     | Atomic execution coordinator; runs one task per tick (`tickRun`); manages background cron sweeps (`sweepDueRuns`); guarantees idempotent state transitions. | Never runs multiple steps in a single tick; never forces an awaiting approval run into completed.                                     |

---

## 4. Relational Data Model

Implemented identically in SQLite (`src/db/agency.schema.ts`) and PostgreSQL (`src/db/pg/agency.schema.ts`), guarded by `src/db/schema-parity.test.ts`.

```mermaid
erDiagram
    AGENCY_RUNS ||--o{ AGENCY_TASKS : contains
    AGENCY_RUNS ||--o{ AGENCY_FINDINGS : yields
    AGENCY_RUNS ||--o{ AGENCY_EVENTS : logs

    AGENCY_RUNS {
        string id PK
        string project_id FK
        string objective
        string target_url
        string status
        string stage
        string next_action_kind
        datetime next_action_at
        text summary_json
        string last_error_code
        datetime created_at
        datetime updated_at
        datetime completed_at
    }

    AGENCY_TASKS {
        string id PK
        string run_id FK
        int seq
        string kind
        string status
        string provider_ref
        int attempt
        text input_json
        text output_json
        datetime started_at
        datetime finished_at
    }

    AGENCY_FINDINGS {
        string id PK
        string run_id FK
        string task_id FK
        string kind
        string severity
        string title
        text evidence_json
        string status
        text qc_note
        datetime created_at
    }

    AGENCY_EVENTS {
        string id PK
        string run_id FK
        string task_id FK
        string type
        string message
        text data_json
        datetime created_at
    }
```

---

## 5. Execution Lifecycle & State Machine

```
[Start]
  │
  ▼
[planning] ──────────► Director plans 3 sequential tasks
  │                    (site_audit, quality_review, director_review)
  ▼
[awaiting_external] ──► Specialist initiates crawl, stores auditId,
  │                    and parks workflow on 60s poll timer
  ▼
[running] ────────────► Specialist harvests findings (stage: quality_review)
  │
  ▼
[running] ────────────► Quality Controller reviews findings (stage: director_review)
  │
  ▼
[awaiting_approval] ──► Director builds summary, schedules +24h pause.
  │                    Workflow halts completely for human review.
  ▼
[completed / failed] ─► Terminal states (immobile)
```

---

## 6. Safety & Boundary Guarantees

Enforced continuously by [src/server/agency/boundaries.test.ts](file:///C:/Users/onlym/development/open-seo/src/server/agency/boundaries.test.ts):

1. **Zero External Communications:** No imports of `@/server/email`, `@/server/referrals`, or `@/server/trustpilot`.
2. **Zero Unmonitored Network Calls:** Pure core contains zero `fetch()` calls. All network traffic routes through typed services.
3. **Multi-Tenant Isolation:** Project IDs scope all task queries, runs, and MCP handlers.
4. **Immutable Audit Trail:** All state transitions generate structured rows in `agency_events`.
