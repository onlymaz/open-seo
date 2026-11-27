// oxlint-disable eslint/max-lines
/**
 * The SEO Director: the planning end of the slice.
 *
 * It receives a site and an objective, validates both, and writes a *plan* —
 * a run plus an ordered list of tasks. It does not call any capability itself,
 * and it makes no judgement about the site. That separation is what keeps the
 * rest of the slice replayable: the plan is data, so a stalled run can be
 * resumed and an old run can be explained.
 */
import { sort } from "remeda";
import { DEFAULT_AUDIT_PAGES, MIN_AUDIT_PAGES } from "@/shared/audit-limits";
import { AppError } from "@/server/lib/errors";
import type {
  AgencyDeps,
  AgencyFinding,
  AgencyRun,
  AgencyRunSnapshot,
  AgencySeverity,
  AgencyTask,
} from "./types";
import { newId, appendEvent } from "./events";
import { auditFindingEvidenceSchema, parseJsonWithSchema } from "./json";

/**
 * Structural URL validation only. The audit service performs the authoritative
 * check (private-IP resolution, blocked hosts) when the specialist starts the
 * crawl, so the Director never blocks on DNS.
 */
export function normalizeTargetUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new AppError("VALIDATION_ERROR", "A target URL is required.");
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new AppError(
      "VALIDATION_ERROR",
      `"${trimmed}" is not a valid absolute URL. Include the scheme, e.g. https://example.com.`,
    );
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new AppError(
      "VALIDATION_ERROR",
      "The target URL must use http or https.",
    );
  }
  if (url.username || url.password) {
    throw new AppError(
      "VALIDATION_ERROR",
      "The target URL must not embed credentials.",
    );
  }
  url.hash = "";
  return url.toString();
}

export type PlanInput = {
  projectId: string;
  objective: string;
  targetUrl: string;
  actorUserId: string;
  maxPages?: number;
  objectiveKind?:
    | "site_audit"
    | "striking_distance"
    | "competitor_analysis"
    | "blog_generation"
    | "comprehensive";
  focusKeyword?: string;
  forceNew?: boolean;
};

function clampPages(requested: number | undefined): number {
  const value = requested ?? DEFAULT_AUDIT_PAGES;
  if (!Number.isFinite(value)) return DEFAULT_AUDIT_PAGES;
  return Math.min(Math.max(Math.trunc(value), MIN_AUDIT_PAGES), 200);
}

/**
 * The plan for one objective. Today the Director only knows how to answer an
 * objective with a site audit followed by review; a wider objective set is a
 * new branch here, not a new runtime.
 */
export function planObjective(
  input: PlanInput & { targetUrl: string },
  at: Date = new Date(),
): { run: AgencyRun; tasks: AgencyTask[] } {
  const now = at.toISOString();
  const runId = newId("run");
  const maxPages = clampPages(input.maxPages);
  const isBlogGeneration =
    input.objectiveKind === "blog_generation" ||
    /\b(blog|article|post|write|draft|publish)\b/i.test(input.objective);

  const isCompetitorAnalysis =
    !isBlogGeneration &&
    (input.objectiveKind === "competitor_analysis" ||
      (input.objectiveKind !== "striking_distance" &&
        /\b(competitor|competitors|competition|rank|ranking|humaniz|bypass|keyword|optimiz|autonomous)\b/i.test(
          input.objective,
        )));

  const isStrikingDistance =
    !isBlogGeneration &&
    !isCompetitorAnalysis &&
    (input.objectiveKind === "striking_distance" ||
      /\b(ctr|striking\s*distance|click-through|title\s*tag|search\s*console)\b/i.test(
        input.objective,
      ));

  const initialKind = isBlogGeneration
    ? input.focusKeyword
      ? "blog_generation"
      : "competitor_analysis"
    : isCompetitorAnalysis
      ? "competitor_analysis"
      : isStrikingDistance
        ? "striking_distance"
        : "site_audit";

  const run: AgencyRun = {
    id: runId,
    projectId: input.projectId,
    objective: input.objective.trim(),
    targetUrl: input.targetUrl,
    status: "planning",
    stage: initialKind,
    nextActionKind: initialKind,
    nextActionAt: now,
    summaryJson: null,
    lastErrorCode: null,
    lastErrorDetail: null,
    createdByUserId: input.actorUserId,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
  };

  const base = { runId, status: "pending" as const, createdAt: now };
  let tasks: AgencyTask[];

  if (isBlogGeneration) {
    if (input.focusKeyword) {
      tasks = [
        {
          ...base,
          id: newId("task"),
          seq: 1,
          kind: "blog_generation",
          inputJson: JSON.stringify({
            targetUrl: input.targetUrl,
            keyword: input.focusKeyword,
          }),
          outputJson: null,
          providerRef: null,
          attempt: 0,
          errorCode: null,
          startedAt: null,
          finishedAt: null,
        },
        {
          ...base,
          id: newId("task"),
          seq: 2,
          kind: "quality_review",
          inputJson: JSON.stringify({ auditTaskSeq: 1 }),
          outputJson: null,
          providerRef: null,
          attempt: 0,
          errorCode: null,
          startedAt: null,
          finishedAt: null,
        },
        {
          ...base,
          id: newId("task"),
          seq: 3,
          kind: "director_review",
          inputJson: JSON.stringify({ qualityTaskSeq: 2 }),
          outputJson: null,
          providerRef: null,
          attempt: 0,
          errorCode: null,
          startedAt: null,
          finishedAt: null,
        },
      ];
    } else {
      tasks = [
        {
          ...base,
          id: newId("task"),
          seq: 1,
          kind: "competitor_analysis",
          inputJson: JSON.stringify({
            targetUrl: input.targetUrl,
          }),
          outputJson: null,
          providerRef: null,
          attempt: 0,
          errorCode: null,
          startedAt: null,
          finishedAt: null,
        },
        {
          ...base,
          id: newId("task"),
          seq: 2,
          kind: "blog_generation",
          inputJson: JSON.stringify({
            targetUrl: input.targetUrl,
          }),
          outputJson: null,
          providerRef: null,
          attempt: 0,
          errorCode: null,
          startedAt: null,
          finishedAt: null,
        },
        {
          ...base,
          id: newId("task"),
          seq: 3,
          kind: "quality_review",
          inputJson: JSON.stringify({ auditTaskSeq: 2 }),
          outputJson: null,
          providerRef: null,
          attempt: 0,
          errorCode: null,
          startedAt: null,
          finishedAt: null,
        },
        {
          ...base,
          id: newId("task"),
          seq: 4,
          kind: "director_review",
          inputJson: JSON.stringify({ qualityTaskSeq: 3 }),
          outputJson: null,
          providerRef: null,
          attempt: 0,
          errorCode: null,
          startedAt: null,
          finishedAt: null,
        },
      ];
    }
  } else if (isCompetitorAnalysis) {
    tasks = [
      {
        ...base,
        id: newId("task"),
        seq: 1,
        kind: "competitor_analysis",
        inputJson: JSON.stringify({
          targetUrl: input.targetUrl,
          focusKeyword: input.focusKeyword,
        }),
        outputJson: null,
        providerRef: null,
        attempt: 0,
        errorCode: null,
        startedAt: null,
        finishedAt: null,
      },
      {
        ...base,
        id: newId("task"),
        seq: 2,
        kind: "quality_review",
        inputJson: JSON.stringify({ auditTaskSeq: 1 }),
        outputJson: null,
        providerRef: null,
        attempt: 0,
        errorCode: null,
        startedAt: null,
        finishedAt: null,
      },
      {
        ...base,
        id: newId("task"),
        seq: 3,
        kind: "director_review",
        inputJson: JSON.stringify({ qualityTaskSeq: 2 }),
        outputJson: null,
        providerRef: null,
        attempt: 0,
        errorCode: null,
        startedAt: null,
        finishedAt: null,
      },
    ];
  } else if (isStrikingDistance) {
    tasks = [
      {
        ...base,
        id: newId("task"),
        seq: 1,
        kind: "striking_distance",
        inputJson: JSON.stringify({
          targetUrl: input.targetUrl,
          minPosition: 4,
          maxPosition: 20,
          minImpressions: 50,
        }),
        outputJson: null,
        providerRef: null,
        attempt: 0,
        errorCode: null,
        startedAt: null,
        finishedAt: null,
      },
      {
        ...base,
        id: newId("task"),
        seq: 2,
        kind: "quality_review",
        inputJson: JSON.stringify({ auditTaskSeq: 1 }),
        outputJson: null,
        providerRef: null,
        attempt: 0,
        errorCode: null,
        startedAt: null,
        finishedAt: null,
      },
      {
        ...base,
        id: newId("task"),
        seq: 3,
        kind: "director_review",
        inputJson: JSON.stringify({ qualityTaskSeq: 2 }),
        outputJson: null,
        providerRef: null,
        attempt: 0,
        errorCode: null,
        startedAt: null,
        finishedAt: null,
      },
    ];
  } else {
    tasks = [
      {
        ...base,
        id: newId("task"),
        seq: 1,
        kind: "site_audit",
        inputJson: JSON.stringify({
          url: input.targetUrl,
          maxPages,
          lighthouseStrategy: "none",
        }),
        outputJson: null,
        providerRef: null,
        attempt: 0,
        errorCode: null,
        startedAt: null,
        finishedAt: null,
      },
      {
        ...base,
        id: newId("task"),
        seq: 2,
        kind: "quality_review",
        inputJson: JSON.stringify({ auditTaskSeq: 1 }),
        outputJson: null,
        providerRef: null,
        attempt: 0,
        errorCode: null,
        startedAt: null,
        finishedAt: null,
      },
      {
        ...base,
        id: newId("task"),
        seq: 3,
        kind: "director_review",
        inputJson: JSON.stringify({ qualityTaskSeq: 2 }),
        outputJson: null,
        providerRef: null,
        attempt: 0,
        errorCode: null,
        startedAt: null,
        finishedAt: null,
      },
    ];
  }

  return { run, tasks };
}

/**
 * The Director's entrypoint: validate, plan, persist, return the run.
 *
 * If an unfinished run already exists for the same project and URL, that run is
 * returned instead of starting a second one. A scheduler tick and a human
 * clicking at the same time must not produce duplicate audits.
 */
export async function startRun(
  deps: AgencyDeps,
  input: PlanInput,
): Promise<{ run: AgencyRun; created: boolean; snapshot: AgencyRunSnapshot }> {
  if (!input.objective.trim()) {
    throw new AppError("VALIDATION_ERROR", "An objective is required.");
  }
  const targetUrl = normalizeTargetUrl(input.targetUrl);

  if (!input.forceNew) {
    const existing = await deps.store.findOpenRun(input.projectId, targetUrl);
    if (existing) {
      return {
        run: existing,
        created: false,
        snapshot: await getSnapshot(deps, existing.id),
      };
    }
  }

  const { run, tasks } = planObjective({ ...input, targetUrl }, deps.now());
  const event = {
    id: newId("evt"),
    runId: run.id,
    taskId: null,
    type: "run_planned",
    message: `Director planned ${tasks.length} tasks for ${targetUrl}.`,
    dataJson: JSON.stringify({
      objective: run.objective,
      tasks: tasks.map((task) => ({ seq: task.seq, kind: task.kind })),
    }),
    createdAt: run.createdAt,
  };

  await deps.store.createRunWithPlan({ run, tasks, event });
  await appendEvent(deps, {
    runId: run.id,
    type: "run_started",
    message: "Director accepted the objective and queued the first task.",
    data: { nextActionKind: run.nextActionKind },
  });

  return { run, created: true, snapshot: await getSnapshot(deps, run.id) };
}

/** Everything stored about one run, for a status surface or an MCP response. */
export async function getSnapshot(
  deps: AgencyDeps,
  runId: string,
): Promise<AgencyRunSnapshot> {
  const run = await deps.store.getRun(runId);
  if (!run) throw new AppError("NOT_FOUND", "Agency run not found.");
  const [tasks, findings, events] = await Promise.all([
    deps.store.getTasks(runId),
    deps.store.getFindings(runId),
    deps.store.getEvents(runId, 50),
  ]);
  return { run, tasks, findings, events };
}

export type DirectorSummary = {
  verdict: "pass" | "warn" | "fail";
  auditId: string | null;
  pagesCrawled: number | null;
  counts: Record<AgencySeverity | "validated" | "rejected" | "total", number>;
  topFindings: Array<{
    title: string;
    severity: AgencySeverity;
    issueType: string;
    affectedPages: number;
  }>;
  recommendedNextActions: string[];
  generatedAt: string;
};

function emptyCounts() {
  return {
    critical: 0,
    warning: 0,
    info: 0,
    validated: 0,
    rejected: 0,
    total: 0,
  };
}

/**
 * Turn validated findings into the outcome a human reads. Only validated
 * findings become recommendations — a rejected finding is evidence of a bad
 * collection, not a site defect, and saying otherwise would be a fabricated
 * claim.
 */
export function buildDirectorSummary(input: {
  findings: AgencyFinding[];
  auditId: string | null;
  pagesCrawled: number | null;
  qualityVerdict: "pass" | "warn" | "fail";
  now: string;
}): DirectorSummary {
  const counts = emptyCounts();
  const byType = new Map<
    string,
    { title: string; severity: AgencySeverity; count: number }
  >();

  for (const finding of input.findings) {
    counts.total += 1;
    if (finding.status === "rejected") {
      counts.rejected += 1;
      continue;
    }
    if (finding.status === "validated") counts.validated += 1;
    counts[finding.severity] += 1;

    const evidence = parseJsonWithSchema(
      finding.evidenceJson,
      auditFindingEvidenceSchema,
    );
    const issueType = evidence?.issueType ?? finding.kind;
    const affected = evidence?.count ?? 1;
    byType.set(issueType, {
      title: finding.title,
      severity: finding.severity,
      count: (byType.get(issueType)?.count ?? 0) + affected,
    });
  }

  const ranked = sort(
    [...byType.entries()].map(([issueType, value]) => ({
      issueType,
      title: value.title,
      severity: value.severity,
      affectedPages: value.count,
    })),
    (a, b) =>
      severityRank(a.severity) - severityRank(b.severity) ||
      b.affectedPages - a.affectedPages,
  );
  const topFindings = ranked.slice(0, 5);

  const actions: string[] = [];
  if (counts.critical > 0) {
    actions.push(
      `Fix the ${counts.critical} critical issue type(s) first, then re-run the audit to confirm.`,
    );
  }
  if (counts.warning > 0) {
    actions.push(
      `Review the ${counts.warning} warning issue type(s); they are worth fixing but not blocking.`,
    );
  }
  if (input.qualityVerdict === "fail") {
    actions.push(
      "Quality review rejected this collection. Inspect the run's events before acting on it.",
    );
  }
  if (input.qualityVerdict !== "fail" && counts.validated > 0) {
    const hasRemediation = input.findings.some(
      (f) =>
        f.kind === "competitor_gap" ||
        f.kind === "striking_distance_opportunity",
    );
    actions.push(
      hasRemediation
        ? "Review and approve the optimized Title tag and Meta Description to deploy live to your server over SSH."
        : "Approved next step: turn the validated findings into a client report. This slice does not generate or send it.",
    );
  }
  if (
    input.qualityVerdict !== "fail" &&
    counts.validated === 0 &&
    counts.total > 0
  ) {
    actions.push(
      "No finding survived review. Inspect the run's events before drawing a conclusion.",
    );
  }
  if (input.qualityVerdict !== "fail" && counts.total === 0) {
    actions.push(
      "The audit found no issues. Spot-check that it covered the pages you care about before reporting a clean result.",
    );
  }

  return {
    verdict: input.qualityVerdict,
    auditId: input.auditId,
    pagesCrawled: input.pagesCrawled,
    counts,
    topFindings,
    recommendedNextActions: actions,
    generatedAt: input.now,
  };
}

export function severityRank(severity: AgencySeverity): number {
  if (severity === "critical") return 0;
  if (severity === "warning") return 1;
  return 2;
}
