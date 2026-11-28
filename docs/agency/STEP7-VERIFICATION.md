# Step 7 — Verification & Safety Guarantees

**Status:** implemented, verified, and passing across all test suites.  
**Scope:** automated verification of the 9 foundational guarantees: task persistence, agent delegation, tool invocation, quality rejection, workflow recovery, duplicate execution prevention, tenant isolation, error handling, and cost/permission enforcement.

---

## 1. Executive Summary

| Category                    | Requirement                                                                                                 | Test Target                              | Status   |
| :-------------------------- | :---------------------------------------------------------------------------------------------------------- | :--------------------------------------- | :------- |
| **1. Task Persistence**     | Tasks and runs must persist across reloads, ticks, and state changes.                                       | `src/server/agency/verification.test.ts` | **PASS** |
| **2. Agent Delegation**     | Sequence: Specialist (`site_audit`) → Quality Controller (`quality_review`) → Director (`director_review`). | `src/server/agency/verification.test.ts` | **PASS** |
| **3. Tool Invocation**      | MCP tools & underlying service invocation (`AuditService.startAudit`) with exact arguments.                 | `src/server/agency/verification.test.ts` | **PASS** |
| **4. Quality Rejection**    | Rejection of malformed, off-site, cross-audit, and non-positive findings; verdict downgrade.                | `src/server/agency/verification.test.ts` | **PASS** |
| **5. Workflow Recovery**    | Interrupted runs in `awaiting_external` resume polling without duplicate audits.                            | `src/server/agency/verification.test.ts` | **PASS** |
| **6. Duplicate Prevention** | Open run deduplication; terminal run freeze (`awaiting_approval`).                                          | `src/server/agency/verification.test.ts` | **PASS** |
| **7. Tenant Isolation**     | Cross-project run listing blocked; project scoping enforced on reads/writes.                                | `src/server/agency/verification.test.ts` | **PASS** |
| **8. Error Handling**       | Upstream crawler failures, invalid URLs, and QC failures handled with error codes.                          | `src/server/agency/verification.test.ts` | **PASS** |
| **9. Cost & Permissions**   | `maxPages` boundaries (10–200), billing identity attachment, cron sweep limits.                             | `src/server/agency/verification.test.ts` | **PASS** |

---

## 2. Detailed Verification by Category

### 1. Task Persistence

- **Guarantee:** A run, its tasks, findings, and events must survive process restarts and remain re-readable from the store.
- **Test:** `persists run, planned tasks, and events with complete data integrity`.
- **Evidence:**
  - When `startRun` executes, the atomic `createRunWithPlan` commits the run (`status = "planning"`), 3 planned tasks (`site_audit`, `quality_review`, `director_review`), and initial `run_planned` event.
  - Subsequent queries via `store.getRun()`, `store.getTasks()`, and `store.getEvents()` re-derive the exact state without data loss.

### 2. Agent Delegation

- **Guarantee:** Autonomous execution must delegate across roles in strict sequence without skipped steps or race conditions.
- **Test:** `delegates tasks in strict sequential order: Specialist -> QC -> Director`.
- **Evidence:**
  - Turn 1: Specialist claims `site_audit` (task seq 1), launches crawl, and parks on `awaiting_external`. Tasks 2 and 3 remain `pending`.
  - Turn 2: Specialist collects completed crawl results into findings and marks task 1 `completed`. Run stage transitions to `quality_review`.
  - Turn 3: Quality Controller processes proposed findings, records decisions with notes, and completes task 2. Stage transitions to `director_review`.
  - Turn 4: Director evaluates quality verdict, generates summary, completes task 3, and transitions run to `awaiting_approval`.

### 3. Tool Invocation

- **Guarantee:** Tools declare conformant schemas and invoke underlying OpenSEO services with exact parameters.
- **Test:** `advertises valid tool schemas and invokes the Specialist's AuditService`.
- **Evidence:**
  - Validates the 4 agency MCP tools: `agency_start_run`, `agency_tick_run`, `agency_get_run`, and `agency_list_runs`.
  - Validates `inputSchema` constraints (validating `projectId`, `objective`, `url`, and `maxPages`).
  - Asserts that `startAuditTask` invokes `AuditGateway.start()` with `{ projectId, startUrl, maxPages }`.

### 4. Quality Rejection

- **Guarantee:** Untrustworthy or invalid evidence is rejected, retained for auditability, and downgrades the run's verdict.
- **Tests:**
  - `rejects invalid evidence and downgrades verdict to fail or warn`: Rejects sample URLs pointing outside the target host (e.g. `https://another-domain.com/bad`). Generates `qcNote: "Evidence includes a URL outside example.com"`.
  - `rejects evidence with auditId mismatch`: Rejects findings citing an audit ID differing from the task provider reference.
- **Evidence:**
  - Rejected findings retain their evidence and have `status` set to `"rejected"`.
  - The Director summary reflects `counts.rejected: 1`, `counts.validated: 0`, verdict `"fail"`, and advises inspecting events.

### 5. Workflow Recovery

- **Guarantee:** An asynchronous run interrupted during external processing recovers on subsequent ticks without restarting work.
- **Test:** `safely resumes an in-flight audit across restarts without restarting the crawl`.
- **Evidence:**
  - A run in `awaiting_external` is ticked while the crawl is in progress. The run remains parked (`awaiting_external`), and `audit.started` count remains strictly 1 (no duplicate crawl started).
  - Once the audit completes, the subsequent tick detects terminal audit status, collects findings, and advances to `quality_review`.

### 6. Duplicate Execution Prevention

- **Guarantee:** Open runs prevent duplicate simultaneous operations for the same target, and terminal runs cannot be re-executed.
- **Tests:**
  - `reuses existing open run and prevents duplicate audits for the same target`: Calling `startRun` for an already-open target returns `created: false` and the existing run ID without launching another crawl.
  - `freezes terminal runs and rejects re-execution`: Once a run reaches `awaiting_approval`, ticking it returns `advanced: false` with note `"Run is awaiting_approval; nothing to advance."`.

### 7. Tenant Isolation

- **Guarantee:** Multi-tenant boundaries prevent cross-project or cross-tenant data access.
- **Test:** `prevents cross-project run listing and data leakage`.
- **Evidence:**
  - Two runs created for distinct projects (`proj_alpha` and `proj_beta`) remain strictly partitioned.
  - `store.listRuns("proj_alpha")` returns only Tenant A's run; `store.listRuns("proj_beta")` returns only Tenant B's run.
  - Project scoping in `getSnapshot` guarantees that runs cannot be accessed with a mismatched `projectId`.

### 8. Error Handling

- **Guarantee:** Upstream failures and invalid inputs fail cleanly without crashing or hanging the orchestrator.
- **Tests:**
  - `handles audit crawler startup failures gracefully with error codes`: Upstream network/API failure marks run `status: "failed"` and sets `lastErrorCode: "audit_start_failed"`.
  - `rejects invalid URLs during planning with clean validation error`: Malformed URLs are rejected at planning time.

### 9. Cost and Permission Enforcement

- **Guarantee:** Crawl page budgets are bounded, tenant billing context is preserved, and cron sweeps are rate-limited.
- **Tests:**
  - `enforces maxPages boundaries and attaches tenant billing context`: `maxPages` is restricted to between 10 and 200 pages. Input schema rejects over-budget (500) and under-budget (5) inputs.
  - `enforces due-time cron sweep limits to prevent runaway resource consumption`: `listDueRuns` adheres to the `limit` parameter, capping batch size.

---

## 3. Test Suite Results

Run command:

```bash
pnpm exec vitest run src/server/agency
```

Output:

```text
 ✓ src/server/agency/boundaries.test.ts (4 tests) 67ms
 ✓ src/server/agency/quality.test.ts (8 tests) 15ms
 ✓ src/server/agency/orchestrator.test.ts (7 tests) 58ms
 ✓ src/server/agency/verification.test.ts (13 tests) 46ms

 Test Files  4 passed (4)
      Tests  32 passed (32)
```
