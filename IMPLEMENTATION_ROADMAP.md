# Implementation Roadmap — Autonomous SEO Agency

**Version:** 1.0.0  
**Current Milestone:** Phase 1 Complete (Foundation & Vertical Slice Verified)  
**Next Milestone:** Phase 2 (Multi-Specialist Expansion & Client Deliverables)

---

## 1. Roadmap Architecture

The implementation of the Autonomous SEO Agency is divided into three structured phases, moving from foundational safety and deterministic execution to multi-specialist autonomy and closed-loop campaign delivery.

```
┌────────────────────────────────────────────────────────────────────────┐
│ PHASE 1: Autonomous Foundation & Safety Slice            [COMPLETED]   │
│ - Baseline audit, MCP capability matrix, orchestration decision        │
│ - Dual-dialect schema (agency_runs, agency_tasks, agency_findings)     │
│ - Specialist + QC + Director vertical slice & 9-point verification     │
├────────────────────────────────────────────────────────────────────────┤
│ PHASE 2: Multi-Specialist Expansion & Client Deliverables  [CURRENT]   │
│ - Client-facing HTML/Markdown report generation (seo-report skill)     │
│ - Keyword & SERP Specialist integration                                │
│ - Competitor & Domain Intelligence Specialist                          │
│ - Formal Human Approval workflow (agency_approvals table)              │
├────────────────────────────────────────────────────────────────────────┤
│ PHASE 3: Closed-Loop Strategic Campaigns & Budget Guards [UPCOMING]  │
│ - Multi-step campaign chaining (audit → fix plan → content brief)      │
│ - AI Visibility & Search Engine Optimization Specialist                │
│ - Credit Hold & Settle budget governance for paid API calls            │
│ - Automated competitive strategy duels & content re-checks             │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Phase 1: Autonomous Foundation & Slice — COMPLETED

| Milestone / Deliverable        | Status   | Verification & Evidence                                                                                                                                                    |
| :----------------------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **OpenSEO Baseline Audit**     | **DONE** | Complete code audit, LOC analysis, dual-dialect parity ([OPENSEO_BASELINE.md](file:///C:/Users/onlym/development/open-seo/OPENSEO_BASELINE.md)).                           |
| **MCP Capability Matrix**      | **DONE** | 89 tools inventoried, categorized, and live-tested ([MCP_CAPABILITY_MATRIX.md](file:///C:/Users/onlym/development/open-seo/MCP_CAPABILITY_MATRIX.md)).                     |
| **Skills Catalog Audit**       | **DONE** | 28 skills mapped (15 domain, 13 maintainer) ([SKILLS_AUDIT.md](file:///C:/Users/onlym/development/open-seo/SKILLS_AUDIT.md)).                                              |
| **Orchestration Decision**     | **DONE** | Native engine chosen; LangGraph/Temporal rejected ([ORCHESTRATION_DECISION.md](file:///C:/Users/onlym/development/open-seo/ORCHESTRATION_DECISION.md)).                    |
| **Agency Architecture**        | **DONE** | 3-tier model, 4 state tables, zero-chat agent design ([AUTONOMOUS_AGENCY_ARCHITECTURE.md](file:///C:/Users/onlym/development/open-seo/AUTONOMOUS_AGENCY_ARCHITECTURE.md)). |
| **Commercial Code Isolation**  | **DONE** | SaaS billing gated; boundaries enforced ([COMMERCIAL_CODE_DEPENDENCIES.md](file:///C:/Users/onlym/development/open-seo/COMMERCIAL_CODE_DEPENDENCIES.md)).                  |
| **Live Vertical Slice**        | **DONE** | Real crawl of `https://example.com/`, 4 findings validated live ([step6-live-run.json](file:///C:/Users/onlym/development/open-seo/docs/agency/step6-live-run.json)).      |
| **9-Point Verification Suite** | **DONE** | 32/32 unit tests passing, all safety guarantees verified ([PHASE1_TEST_REPORT.md](file:///C:/Users/onlym/development/open-seo/PHASE1_TEST_REPORT.md)).                     |

---

## 3. Phase 2: Multi-Specialist Expansion & Client Deliverables — NEXT

### Milestone 2.1: Client-Facing Report Generation

- **Objective:** Transform the Director's raw `summary_json` into a polished, branded client deliverable.
- **Architecture:**
  - Connect the Director's final step to the existing `seo-report` skill.
  - Generate exportable HTML and PDF reports with visual charts.
  - Expose an authenticated shareable client preview URL (`/reports/agency/:runId`).

### Milestone 2.2: Keyword & SERP Specialist

- **Objective:** Add autonomous keyword discovery and search intent mapping to agency objectives.
- **Architecture:**
  - Create `src/server/agency/keyword-specialist.ts`.
  - Wire `research_keywords`, `get_keyword_metrics`, and `keyword-clustering` into the task planner.
  - QC Rules: verify search volume > 0, validate keyword relevance to target domain, filter duplicate queries.

### Milestone 2.3: Competitor & Domain Specialist

- **Objective:** Autonomous competitive gap analysis.
- **Architecture:**
  - Create `src/server/agency/competitor-specialist.ts`.
  - Pull domain metrics and backlink profiles (`get_domain_overview`, `get_backlinks_overview`).
  - Identify keyword overlaps and content gaps where competitors outrank the target domain.

### Milestone 2.4: Human Approval & Rejection Records

- **Objective:** Formalize human oversight beyond an informal status pause.
- **Architecture:**
  - Add `agency_approvals` table (`run_id`, `actor_user_id`, `decision: "approved" | "rejected"`, `feedback`, `approved_at`).
  - Add MCP tool `agency_approve_run` and `agency_reject_run`.
  - Rejecting a run prompts the Director to re-plan with user feedback; approving moves the run to `completed`.

---

## 4. Phase 3: Closed-Loop Campaigns & Budget Governance — FUTURE

### Milestone 3.1: Multi-Step Autonomous Campaign Chaining

- **Objective:** Transition from one-off audits to chained multi-phase campaigns.
- **Pipeline:**
  ```
  1. Technical Audit ──► 2. Keyword & Content Gap Analysis ──► 3. Content Brief Generation ──► 4. IndexNow Submission & Tracking
  ```

### Milestone 3.2: AI Visibility & Search Intelligence Specialist

- **Objective:** Autonomous monitoring of brand citations across generative search engines (ChatGPT Search, Perplexity, Claude).
- **Pipeline:**
  - Specialist runs prompt discovery (`generate_ai_visibility_prompts`).
  - Evaluates Share of Voice trends (`get_ai_visibility_trend`).
  - QC Controller verifies citation URLs against known competitor domains.

### Milestone 3.3: Budget Hold & Settle Governance

- **Objective:** Protect self-hosted operators from runaway third-party API costs.
- **Architecture:**
  - Pre-allocate credit holds before specialist tasks invoke DataForSEO or OpenRouter.
  - Enforce maximum cost ceilings per run (`budgetCap: 500 credits`).
  - Automatically abort tasks if upstream cost estimates exceed the allocated threshold.

---

## 5. Summary of Deliverables Created

```
C:\Users\onlym\development\open-seo\
├── OPENSEO_BASELINE.md                  # Comprehensive code audit & inventory
├── MCP_CAPABILITY_MATRIX.md             # 89 MCP tools categorized & verified
├── SKILLS_AUDIT.md                      # 28 skills cataloged (15 domain, 13 maintainer)
├── ORCHESTRATION_DECISION.md            # Architectural evaluation & native engine decision
├── AUTONOMOUS_AGENCY_ARCHITECTURE.md    # Multi-agent role design, state model, safety bounds
├── COMMERCIAL_CODE_DEPENDENCIES.md      # Upstream SaaS billing audit & API running costs
├── PHASE1_TEST_REPORT.md                # Live vertical slice & 9-point verification report
└── IMPLEMENTATION_ROADMAP.md            # Phase 1, Phase 2, and Phase 3 roadmap
```
