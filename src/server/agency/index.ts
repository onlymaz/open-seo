/**
 * Public surface of the agency slice.
 *
 * Callers get the Director (`startRun`, `runObjective`), the scheduler
 * (`tickRun`, `sweepDueRuns`), and the read model (`getSnapshot`). The
 * specialist and Quality Controller are internal: they are steps of a run, not
 * things another caller should invoke directly.
 */
export {
  getSnapshot,
  runObjective,
  startRun,
  sweepDueRuns,
  tickRun,
  APPROVAL_WINDOW_MS,
} from "./orchestrator";
export { decideRun } from "./approval";
export type { ApprovalDecision, DecideRunInput } from "./approval";
export { jsonObjectSchema, parseJsonObject, parseJsonWithSchema } from "./json";
export type { PlanInput } from "./director";
export type {
  AgencyBillingContext,
  AgencyDeps,
  AgencyEvent,
  AgencyFinding,
  AgencyRun,
  AgencyRunSnapshot,
  AgencyRunStatus,
  AgencyTask,
  AgencyTickResult,
} from "./types";
