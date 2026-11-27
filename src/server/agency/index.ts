/**
 * Public surface of the agency slice: the Director (`runObjective`), the
 * scheduler step (`tickRun`), the read model (`getSnapshot`), the human
 * decision (`decideRun`) and the approved SSH write-back. The specialists and
 * the Quality Controller are internal steps of a run.
 */
export { getSnapshot, runObjective, tickRun } from "./orchestrator";
export { decideRun } from "./approval";
export { appendEvent } from "./events";
export { jsonObjectSchema, parseJsonWithSchema } from "./json";
export { applyMetaTagsViaSsh } from "./dispatch/ssh-dispatcher";
export type { AgencyRun, AgencyRunSnapshot } from "./types";
