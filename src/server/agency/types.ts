/**
 * Types for the Step 6 agency vertical slice.
 *
 * The slice is deliberately deterministic: every step is a function that reads
 * stored state, calls one existing OpenSEO capability, and writes the result
 * back. No model decides what happens next, so a run can be replayed and a
 * stalled run can be explained by its own event log.
 *
 * Nothing in this module publishes content or sends external communication.
 */

export type AgencyRunStatus =
  | "planning"
  | "awaiting_external"
  | "running"
  | "awaiting_approval"
  | "completed"
  | "failed";

export type AgencyTaskStatus =
  | "pending"
  | "running"
  | "awaiting_external"
  | "completed"
  | "failed"
  | "skipped";

export type AgencyFindingStatus = "proposed" | "validated" | "rejected";

export type AgencySeverity = "critical" | "warning" | "info";

/** The task kinds this slice knows how to execute. */
export type AgencyTaskKind =
  | "site_audit"
  | "striking_distance"
  | "competitor_analysis"
  | "blog_generation"
  | "quality_review"
  | "director_review";

export type AgencyRun = {
  id: string;
  projectId: string;
  objective: string;
  targetUrl: string;
  status: AgencyRunStatus;
  stage: string;
  nextActionKind: string | null;
  nextActionAt: string | null;
  summaryJson: string | null;
  lastErrorCode: string | null;
  lastErrorDetail: string | null;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
};

export type AgencyTask = {
  id: string;
  runId: string;
  seq: number;
  kind: string;
  status: AgencyTaskStatus;
  inputJson: string;
  outputJson: string | null;
  providerRef: string | null;
  attempt: number;
  errorCode: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
};

export type AgencyFinding = {
  id: string;
  runId: string;
  taskId: string;
  kind: string;
  severity: AgencySeverity;
  title: string;
  detail: string | null;
  evidenceJson: string;
  status: AgencyFindingStatus;
  qcNote: string | null;
  createdAt: string;
};

export type AgencyEvent = {
  id: string;
  runId: string;
  taskId: string | null;
  type: string;
  message: string;
  dataJson: string | null;
  createdAt: string;
};

/** What one audit finding points at. Stored verbatim as `evidenceJson`. */
export type AuditFindingEvidence = {
  source: "site_audit";
  auditId: string;
  issueType: string;
  severity: AgencySeverity;
  count: number;
  sampleUrls: string[];
  collectedAt: string;
};

/** Evidence for a striking-distance CTR optimization opportunity. */
export type StrikingDistanceOpportunityEvidence = {
  source: "gsc";
  query: string;
  page: string;
  position: number;
  impressions: number;
  clicks: number;
  currentCtr: number;
  targetCtr: number;
  estimatedMonthlyGain: number;
  currentTitle?: string;
  suggestedTitle: string;
  currentDescription?: string;
  suggestedDescription: string;
  collectedAt: string;
};

export type CompetitorBenchmark = {
  domain: string;
  url: string;
  title: string;
  description: string;
  strengths: string[];
};

export type CompetitorGap = {
  type:
    | "title_length"
    | "title_modifiers"
    | "description_length"
    | "description_cta"
    | "missing_schema"
    | "heading_structure";
  issue: string;
  recommendation: string;
};

export type StrategicAngle = {
  angleName: string;
  title: string;
  description: string;
  rationale: string;
};

export type AgentDeliberationResult = {
  intentAnalysis: string;
  angles: StrategicAngle[];
  chosenTitle: string;
  chosenDescription: string;
  auditorFeedback: string;
  auditorScore: number;
  provider: "gemini" | "openrouter" | "heuristic";
};

/** Evidence for competitor gap intelligence and recommendations. */
export type CompetitorAnalysisEvidence = {
  source: "competitor_analysis";
  targetUrl: string;
  focusKeyword: string;
  currentTitle: string;
  currentTitleLength: number;
  currentDescription: string;
  currentDescriptionLength: number;
  h1Tags: string[];
  h2Tags: string[];
  hasJsonLdSchema: boolean;
  competitorComparisons: CompetitorBenchmark[];
  identifiedGaps: CompetitorGap[];
  proposedTitle: string;
  proposedDescription: string;
  suggestedTitle?: string;
  suggestedDescription?: string;
  page?: string;
  query?: string;
  competitors?: CompetitorBenchmark[];
  agentDeliberation?: AgentDeliberationResult;
  collectedAt: string;
};

/** Evidence for an autonomous blog post drafted and ready for publishing. */
export type BlogPostEvidence = {
  source: "blog_generation";
  targetKeyword: string;
  slug: string;
  title: string;
  titleLength: number;
  metaDescription: string;
  metaDescriptionLength: number;
  h1: string;
  lede: string;
  contentHtml: string;
  wordCount: number;
  estimatedReadTimeMinutes: number;
  schemaJson: string;
  publishedUrl: string;
  targetFile: string;
  fullHtml: string;
  collectedAt: string;
};

export type GscPerformanceRow = {
  query: string;
  page: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
};

export type GscGateway = {
  getPerformance: (input: {
    projectId: string;
    startDate?: string;
    endDate?: string;
  }) => Promise<GscPerformanceRow[]>;
};

export type AuditIssueGroup = {
  issueType: string;
  severity: AgencySeverity;
  count: number;
};

export type AuditIssueRow = {
  id: string;
  pageUrl: string;
  issueType: string;
  severity: AgencySeverity;
  detailsJson: string | null;
};

/** Mirrors AuditService's tier names without importing that module. */
export type AuditLimitTierName = "free" | "paid" | "self_hosted";

export type AuditStatusView = {
  id: string;
  startUrl: string;
  status: "running" | "completed" | "failed";
  pagesCrawled: number;
  pagesTotal: number;
  currentPhase: string | null;
  errorCode: string | null;
};

/**
 * The subset of OpenSEO's audit capability the slice needs. A class-style
 * adapter in `runtime.ts` binds it to AuditService; tests bind it to fixtures.
 */
export type AuditGateway = {
  resolveLimitTier: (customer: AgencyBillingContext) => Promise<AuditLimitTierName>;
  start: (input: {
    actorUserId: string;
    billingCustomer: AgencyBillingContext;
    projectId: string;
    startUrl: string;
    maxPages: number;
    lighthouseStrategy: "none";
    limitTier: AuditLimitTierName;
    renderJavaScript: false;
  }) => Promise<{ auditId: string }>;
  status: (auditId: string, projectId: string) => Promise<AuditStatusView>;
  issueGroups: (auditId: string) => Promise<AuditIssueGroup[]>;
  issues: (
    auditId: string,
    params: {
      severity?: AgencySeverity;
      issueType?: string;
      page: number;
      pageSize: number;
    },
  ) => Promise<AuditIssueRow[]>;
};

/**
 * The identity tuple OpenSEO's services already thread through every call.
 * Typed structurally so this module never imports the billing seam.
 */
export type AgencyBillingContext = {
  organizationId: string;
  userId: string;
  userEmail: string;
  projectId?: string;
};

/** Persistence the orchestrator needs. One implementation writes to D1/Postgres. */
export type AgencyStore = {
  createRunWithPlan: (input: {
    run: AgencyRun;
    tasks: AgencyTask[];
    event: AgencyEvent;
  }) => Promise<void>;
  getRun: (runId: string) => Promise<AgencyRun | null>;
  /**
   * The organization a project belongs to. A scheduler tick has no request
   * identity, so this is how it rebuilds the tuple OpenSEO's services expect.
   */
  getProjectOrganizationId: (projectId: string) => Promise<string | null>;
  listDueRuns: (beforeIso: string, limit: number) => Promise<AgencyRun[]>;
  findOpenRun: (
    projectId: string,
    targetUrl: string,
  ) => Promise<AgencyRun | null>;
  listRuns: (projectId: string, limit: number) => Promise<AgencyRun[]>;
  updateRun: (
    runId: string,
    patch: Partial<
      Pick<
        AgencyRun,
        | "status"
        | "stage"
        | "nextActionKind"
        | "nextActionAt"
        | "summaryJson"
        | "lastErrorCode"
        | "lastErrorDetail"
        | "completedAt"
        | "updatedAt"
      >
    >,
  ) => Promise<void>;
  /**
   * Compare-and-set: apply `patch` only while the run still has `expected`
   * status. Returns false when another writer changed the status first.
   */
  updateRunIfStatus: (
    runId: string,
    expected: AgencyRunStatus,
    patch: Parameters<AgencyStore["updateRun"]>[1],
  ) => Promise<boolean>;
  getTasks: (runId: string) => Promise<AgencyTask[]>;
  updateTask: (
    taskId: string,
    patch: Partial<
      Pick<
        AgencyTask,
        | "status"
        | "outputJson"
        | "providerRef"
        | "attempt"
        | "errorCode"
        | "startedAt"
        | "finishedAt"
      >
    >,
  ) => Promise<void>;
  getFindings: (runId: string) => Promise<AgencyFinding[]>;
  insertFindings: (findings: AgencyFinding[]) => Promise<void>;
  updateFinding: (
    findingId: string,
    patch: Partial<Pick<AgencyFinding, "status" | "qcNote">>,
  ) => Promise<void>;
  appendEvent: (event: AgencyEvent) => Promise<void>;
  getEvents: (runId: string, limit: number) => Promise<AgencyEvent[]>;
};

export type AgencyDeps = {
  store: AgencyStore;
  audit: AuditGateway;
  gsc?: GscGateway;
  now: () => Date;
};

/** Everything a caller needs to render, or decide about, one run. */
export type AgencyRunSnapshot = {
  run: AgencyRun;
  tasks: AgencyTask[];
  findings: AgencyFinding[];
  events: AgencyEvent[];
};

/** Result of one orchestration step. */
export type AgencyTickResult = {
  /** False when the run was already terminal or waiting, so nothing ran. */
  advanced: boolean;
  /** What the step did, in one line, for logs and MCP text output. */
  note: string;
  snapshot: AgencyRunSnapshot;
};
