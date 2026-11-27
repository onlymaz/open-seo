/**
 * Striking-Distance CTR Specialist.
 *
 * Discovers search queries currently ranking on Google Search Console between
 * positions 4 and 20 ("striking distance" of top rankings) with meaningful
 * impressions, and crafts high-converting, search-intent matched Title and
 * Meta Description rewrites to capture lost organic clicks.
 */
import type {
  AgencyBillingContext,
  AgencyDeps,
  AgencyFinding,
  AgencyRun,
  AgencySeverity,
  AgencyTask,
  StrikingDistanceOpportunityEvidence,
} from "./types";
import { appendEvent, newId } from "./events";
import { parseJsonWithSchema, strikingDistanceInputSchema } from "./json";

const DEFAULT_MIN_POSITION = 4.0;
const DEFAULT_MAX_POSITION = 20.0;
const DEFAULT_MIN_IMPRESSIONS = 50;
const MAX_OPPORTUNITIES = 10;

function capitalize(text: string): string {
  return text.replace(/\b\w/g, (char) => char.toUpperCase());
}

/** Formats a high-CTR title tag front-loaded with the target query, <= 60 chars. */
export function generateOptimizedTitle(
  query: string,
  siteName = "Text Humanize",
): string {
  const cap = capitalize(query.trim());
  const candidate = `${cap} — Free Online Tool | ${siteName}`;
  if (candidate.length <= 60) return candidate;
  const shorter = `${cap} | ${siteName}`;
  if (shorter.length <= 60) return shorter;
  return cap.slice(0, 57) + "…";
}

/** Formats a high-converting meta description with benefit + CTA, <= 155 chars. */
export function generateOptimizedDescription(query: string): string {
  const q = query.trim();
  const desc = `Looking for ${q}? Transform text into natural, human-grade writing with undetectable quality. Fast, free, and easy to use — try it now!`;
  if (desc.length <= 155) return desc;
  return `Convert ${q} easily with natural, human-quality phrasing and high readability. Free online tool — try it now!`;
}

export async function runStrikingDistanceTask(
  deps: AgencyDeps,
  input: {
    run: AgencyRun;
    task: AgencyTask;
    billing: AgencyBillingContext;
  },
): Promise<void> {
  const { run, task } = input;
  const now = deps.now();

  const parsedInput = parseJsonWithSchema(
    task.inputJson,
    strikingDistanceInputSchema,
  );
  const minPos = parsedInput?.minPosition ?? DEFAULT_MIN_POSITION;
  const maxPos = parsedInput?.maxPosition ?? DEFAULT_MAX_POSITION;
  const minImpressions = parsedInput?.minImpressions ?? DEFAULT_MIN_IMPRESSIONS;

  await deps.store.updateTask(task.id, {
    status: "running",
    attempt: task.attempt + 1,
    startedAt: now.toISOString(),
    errorCode: null,
  });

  if (!deps.gsc) {
    const errorMsg =
      "Google Search Console gateway is not configured for this agency environment.";
    await deps.store.updateTask(task.id, {
      status: "failed",
      errorCode: "gsc_not_configured",
      finishedAt: now.toISOString(),
      outputJson: JSON.stringify({ error: errorMsg }),
    });
    await appendEvent(deps, {
      runId: run.id,
      taskId: task.id,
      type: "task_failed",
      message: errorMsg,
      data: { reason: "missing_gsc_gateway" },
    });
    await deps.store.updateRun(run.id, {
      status: "failed",
      lastErrorCode: "gsc_not_configured",
      lastErrorDetail: errorMsg,
      updatedAt: now.toISOString(),
    });
    return;
  }

  try {
    const performanceRows = await deps.gsc.getPerformance({
      projectId: run.projectId,
      startDate: parsedInput?.startDate,
      endDate: parsedInput?.endDate,
    });

    // Filter to queries within striking distance with adequate impression volume
    const candidates = performanceRows.filter((row) => {
      return (
        row.position >= minPos &&
        row.position <= maxPos &&
        row.impressions >= minImpressions &&
        row.query.trim().length > 0
      );
    });

    // Sort by impressions descending to prioritize biggest traffic opportunities
    candidates.sort((a, b) => b.impressions - a.impressions);
    const topOpportunities = candidates.slice(0, MAX_OPPORTUNITIES);

    const findings: AgencyFinding[] = [];
    const collectedAt = now.toISOString();

    for (const opp of topOpportunities) {
      const currentCtr =
        opp.impressions > 0 ? opp.clicks / opp.impressions : opp.ctr;
      // Benchmark target CTR based on position
      const targetCtr = Math.min(0.12, Math.max(0.04, currentCtr * 2.5));
      const estimatedGain = Math.max(
        1,
        Math.round(opp.impressions * (targetCtr - currentCtr)),
      );

      const suggestedTitle = generateOptimizedTitle(opp.query);
      const suggestedDescription = generateOptimizedDescription(opp.query);

      const evidence: StrikingDistanceOpportunityEvidence = {
        source: "gsc",
        query: opp.query,
        page: opp.page,
        position: opp.position,
        impressions: opp.impressions,
        clicks: opp.clicks,
        currentCtr: Math.round(currentCtr * 10000) / 10000,
        targetCtr: Math.round(targetCtr * 10000) / 10000,
        estimatedMonthlyGain: estimatedGain,
        suggestedTitle,
        suggestedDescription,
        collectedAt,
      };

      const severity: AgencySeverity =
        opp.impressions >= 500 && currentCtr < 0.015 ? "warning" : "info";

      findings.push({
        id: newId("fnd"),
        runId: run.id,
        taskId: task.id,
        kind: "striking_distance_opportunity",
        severity,
        title: `Optimize CTR for "${opp.query}" (${opp.impressions.toLocaleString()} impressions)`,
        detail: `Ranks at pos ${opp.position.toFixed(1)} with ${opp.impressions.toLocaleString()} impressions and ${(currentCtr * 100).toFixed(1)}% CTR. Rewriting title and meta description could yield +${estimatedGain.toLocaleString()} clicks/mo.`,
        evidenceJson: JSON.stringify(evidence),
        status: "proposed",
        qcNote: null,
        createdAt: collectedAt,
      });
    }

    if (findings.length > 0) {
      await deps.store.insertFindings(findings);
    }

    const output = {
      totalCandidates: candidates.length,
      opportunitiesRecorded: findings.length,
      topQueries: topOpportunities.map((o) => ({
        query: o.query,
        pos: o.position,
        impressions: o.impressions,
      })),
    };

    await deps.store.updateTask(task.id, {
      status: "completed",
      outputJson: JSON.stringify(output),
      finishedAt: now.toISOString(),
    });

    await appendEvent(deps, {
      runId: run.id,
      taskId: task.id,
      type: "striking_distance_completed",
      message: `Identified ${findings.length} high-potential striking-distance CTR opportunities from GSC data.`,
      data: output,
    });

    await deps.store.updateRun(run.id, {
      status: "running",
      stage: "quality_review",
      nextActionKind: "quality_review",
      nextActionAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });
  } catch (error) {
    const errorMsg =
      error instanceof Error
        ? error.message
        : "Failed to query Search Console data";
    await deps.store.updateTask(task.id, {
      status: "failed",
      errorCode: "gsc_query_failed",
      outputJson: JSON.stringify({ error: errorMsg }),
      finishedAt: now.toISOString(),
    });
    await appendEvent(deps, {
      runId: run.id,
      taskId: task.id,
      type: "task_failed",
      message: `Striking distance task failed: ${errorMsg}`,
      data: { error: errorMsg },
    });
    await deps.store.updateRun(run.id, {
      status: "failed",
      lastErrorCode: "gsc_query_failed",
      lastErrorDetail: errorMsg,
      updatedAt: now.toISOString(),
    });
  }
}
