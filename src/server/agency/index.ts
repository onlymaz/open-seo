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
export { appendEvent } from "./events";
export {
  getAgencyApprovalQueue,
  getAgencyRunStatus,
  submitRunDecision,
  triggerAgencyMission,
} from "./server-actions";
export type {
  ApprovalQueueItem,
  SubmitRunDecisionParams,
  SubmitRunDecisionResult,
  TriggerAgencyMissionParams,
  TriggerAgencyMissionResult,
} from "./server-actions";
export { jsonObjectSchema, parseJsonObject, parseJsonWithSchema } from "./json";
export type { PlanInput } from "./director";
export {
  evaluateProjectSchedule,
  scheduleAutonomousMissions,
} from "./scheduler";
export type {
  AutonomousDecision,
  MissionKind,
  ProjectCadenceConfig,
  ScheduledMissionTrigger,
} from "./scheduler";
export {
  analyzeCompetitorGaps,
  extractHeadings,
  extractMetaDescription,
  extractTitle,
  checkJsonLdSchema,
  formulateCompetitiveDescription,
  formulateCompetitiveTitle,
  getCompetitorBenchmarks,
  identifyGaps,
  runCompetitorAnalysisTask,
} from "./competitor-specialist";
export type {
  AnalyzeCompetitorGapsParams,
  CompetitorAnalysisResult,
} from "./competitor-specialist";
export {
  applyMetaTagsViaSsh,
  formatBackupTimestamp,
  generateBackupPath,
  updateHtmlMetaTags,
  PythonParamikoExecutor,
  SshDispatchError,
} from "./dispatch/ssh-dispatcher";
export type {
  DispatchResult,
  HtmlMetaUpdateResult,
  PageMetaUpdatePayload,
  SshCommandOutput,
  SshConnectionConfig,
  SshDispatcherDeps,
  SshExecutor,
} from "./dispatch/ssh-dispatcher";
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
