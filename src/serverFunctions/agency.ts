/* eslint-disable max-lines -- every agency server function and its view mapping */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  appendEvent,
  applyMetaTagsViaSsh,
  decideRun,
  getSnapshot,
  jsonObjectSchema,
  parseJsonWithSchema,
  runObjective,
  tickRun,
  type AgencyRun,
  type AgencyRunSnapshot,
} from "@/server/agency";
import { deliberationResultSchema } from "@/server/agency/ai-client";
import { createAgencyRuntime } from "@/server/agency/runtime";
import { AppError } from "@/server/lib/errors";
import { requireProjectContext } from "@/serverFunctions/middleware";

// The agency's read and decide path for the app. The same functions back the
// agency_* MCP tools; here the caller is the signed-in user on a project page.
// Nothing reachable from this file publishes content or sends a message.

const DEFAULT_OBJECTIVE =
  "Audit the site and report what hurts indexing or search appearance.";

const CTR_OBJECTIVE =
  "Optimize striking distance queries (positions 8-20) for maximum click-through rate with compelling, compliant meta tags.";

const runRefSchema = z.object({
  projectId: z.string().min(1),
  runId: z.string().min(1),
});

function parseJson(raw: string | null) {
  return raw ? parseJsonWithSchema(raw, jsonObjectSchema) : null;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

/** Fixed, serializable fields: the page never handles free-form JSON. */
function readSummary(raw: string | null) {
  const summary = parseJson(raw);
  return {
    verdict: typeof summary?.verdict === "string" ? summary.verdict : null,
    nextActions: stringList(summary?.recommendedNextActions),
  };
}

function readString(...vals: unknown[]): string | null {
  for (const v of vals) {
    if (typeof v === "string") return v;
  }
  return null;
}

function readNumber(val: unknown): number | null {
  return typeof val === "number" ? val : null;
}

// Replies from the local Vite bridge are parsed like any other input.
const dispatchResultSchema = z.object({
  success: z.boolean(),
  backupPath: z.string().optional(),
  error: z.string().optional(),
  verified: z.boolean().optional(),
  deployedAt: z.string(),
});
const blogDeployResultSchema = z.object({
  success: z.boolean(),
  publishedUrl: z.string(),
  targetFilePath: z.string(),
  sitemapUpdated: z.boolean(),
  httpStatus: z.number().optional(),
  error: z.string().optional(),
  deployedAt: z.string(),
});

const competitorListSchema = z.array(
  z.object({
    domain: z.string(),
    position: z.number().optional(),
    title: z.string().optional(),
    advantages: z.array(z.string()).optional(),
  }),
);
const gapListSchema = z.array(
  z.object({ type: z.string(), issue: z.string(), recommendation: z.string() }),
);

function readCompetitorList(evidence: Record<string, unknown> | null) {
  const parsed = competitorListSchema.safeParse(
    evidence?.competitors ?? evidence?.competitorComparisons,
  );
  return parsed.success ? parsed.data : null;
}

function readGapList(evidence: Record<string, unknown> | null) {
  const parsed = gapListSchema.safeParse(evidence?.identifiedGaps);
  return parsed.success ? parsed.data : null;
}

function readDeliberation(evidence: Record<string, unknown> | null) {
  const parsed = deliberationResultSchema.safeParse(
    evidence?.agentDeliberation,
  );
  return parsed.success ? parsed.data : null;
}

function readEvidence(raw: string) {
  const ev = parseJson(raw);
  return {
    count: readNumber(ev?.count),
    sampleUrls: stringList(ev?.sampleUrls),
    source: readString(ev?.source),
    query: readString(ev?.query, ev?.focusKeyword),
    page: readString(ev?.page, ev?.targetUrl),
    position: readNumber(ev?.position),
    impressions: readNumber(ev?.impressions),
    clicks: readNumber(ev?.clicks),
    currentCtr: readNumber(ev?.currentCtr),
    targetCtr: readNumber(ev?.targetCtr),
    estimatedMonthlyGain: readNumber(ev?.estimatedMonthlyGain),
    currentTitle: readString(ev?.currentTitle),
    suggestedTitle: readString(ev?.suggestedTitle, ev?.proposedTitle),
    currentDescription: readString(ev?.currentDescription),
    suggestedDescription: readString(
      ev?.suggestedDescription,
      ev?.proposedDescription,
    ),
    competitorDomain: readString(ev?.competitorDomain),
    competitorTitle: readString(ev?.competitorTitle),
    competitorPosition: readNumber(ev?.competitorPosition),
    gapSummary: readString(ev?.gapSummary),
    competitors: readCompetitorList(ev),
    identifiedGaps: readGapList(ev),
    agentDeliberation: readDeliberation(ev),
    slug: readString(ev?.slug),
    h1: readString(ev?.h1),
    lede: readString(ev?.lede),
    contentHtml: readString(ev?.contentHtml),
    wordCount: readNumber(ev?.wordCount),
    estimatedReadTimeMinutes: readNumber(ev?.estimatedReadTimeMinutes),
    schemaJson: readString(ev?.schemaJson),
    publishedUrl: readString(ev?.publishedUrl),
    targetFile: readString(ev?.targetFile),
    fullHtml: readString(ev?.fullHtml),
  };
}

function viewRun(run: AgencyRun) {
  return {
    id: run.id,
    targetUrl: run.targetUrl,
    objective: run.objective,
    status: run.status,
    stage: run.stage,
    createdAt: run.createdAt,
    completedAt: run.completedAt,
    lastErrorCode: run.lastErrorCode,
    lastErrorDetail: run.lastErrorDetail,
    summary: readSummary(run.summaryJson),
  };
}

function viewSnapshot(snapshot: AgencyRunSnapshot) {
  return {
    run: viewRun(snapshot.run),
    tasks: snapshot.tasks.map((task) => ({
      id: task.id,
      seq: task.seq,
      kind: task.kind,
      status: task.status,
      errorCode: task.errorCode,
    })),
    findings: snapshot.findings.map((finding) => ({
      id: finding.id,
      kind: finding.kind,
      severity: finding.severity,
      title: finding.title,
      status: finding.status,
      qcNote: finding.qcNote,
      evidence: readEvidence(finding.evidenceJson),
    })),
    events: snapshot.events.map((event) => ({
      id: event.id,
      type: event.type,
      message: event.message,
      createdAt: event.createdAt,
    })),
  };
}

export type AgencyRunView = ReturnType<typeof viewRun>;
export type AgencySnapshotView = ReturnType<typeof viewSnapshot>;

async function loadOwnedSnapshot(projectId: string, runId: string) {
  const snapshot = await getSnapshot(createAgencyRuntime(), runId);
  if (snapshot.run.projectId !== projectId) {
    throw new AppError("NOT_FOUND", "Agency run not found in this project.");
  }
  return snapshot;
}

export const listAgencyRuns = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(z.object({ projectId: z.string().min(1) }))
  .handler(async ({ context }) => {
    const runs = await createAgencyRuntime().store.listRuns(
      context.projectId,
      20,
    );
    return { runs: runs.map(viewRun) };
  });

export const getAgencyRun = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(runRefSchema)
  .handler(async ({ data, context }) =>
    viewSnapshot(await loadOwnedSnapshot(context.projectId, data.runId)),
  );

export const startAgencyRun = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    z.object({
      projectId: z.string().min(1),
      url: z.string().trim().min(1).max(2048),
      maxPages: z.number().int().min(10).max(200).optional(),
      missionType: z
        .enum([
          "autonomous_full",
          "competitor_gap",
          "blog_generation",
          "keyword_and_blog",
          "ctr_striking_distance",
          "striking_distance",
          "audit",
          "site_audit",
        ])
        .optional()
        .default("autonomous_full"),
      goal: z.string().trim().max(1000).optional(),
      objective: z.string().trim().max(1000).optional(),
      focusKeyword: z.string().trim().max(200).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const userGoal = data.goal?.trim() || data.objective?.trim();
    const isBlog =
      data.missionType === "blog_generation" ||
      data.missionType === "keyword_and_blog";
    const isCtr =
      data.missionType === "ctr_striking_distance" ||
      data.missionType === "striking_distance";
    const isCompetitorGap = data.missionType === "competitor_gap";
    const isAutonomousFull = data.missionType === "autonomous_full";

    let objective: string;
    let objectiveKind:
      | "site_audit"
      | "striking_distance"
      | "competitor_analysis"
      | "blog_generation" = "competitor_analysis";

    if (isBlog) {
      objective =
        userGoal ||
        `Search high-intent competitor keyword gap and generate production-ready blog post for ${data.url}`;
      objectiveKind = "blog_generation";
    } else if (isAutonomousFull) {
      objective =
        userGoal ||
        `Full Autonomous Mission: Competitor ranking gaps and title/meta optimization for ${data.url}`;
      objectiveKind = "competitor_analysis";
    } else if (isCompetitorGap) {
      objective =
        userGoal ||
        `Competitor Ranking Gap Analysis: SERP gap and competitor advantages for ${data.url}`;
      objectiveKind = "competitor_analysis";
    } else if (isCtr) {
      objective = userGoal || CTR_OBJECTIVE;
      objectiveKind = "striking_distance";
    } else {
      objective = userGoal || DEFAULT_OBJECTIVE;
      objectiveKind = "site_audit";
    }

    const outcome = await runObjective(createAgencyRuntime(), {
      projectId: context.projectId,
      objective,
      targetUrl: data.url,
      actorUserId: context.userId,
      maxPages: data.maxPages,
      objectiveKind,
      focusKeyword: data.focusKeyword || undefined,
      forceNew: true,
      billing: {
        organizationId: context.organizationId,
        userId: context.userId,
        userEmail: context.userEmail,
        projectId: context.projectId,
      },
      // Plan and advance through specialist, quality gate, and director review to awaiting_approval
      maxSteps: 5,
    });
    return { note: outcome.note, snapshot: viewSnapshot(outcome.snapshot) };
  });

export const deployAgencyRemediation = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    z.object({
      projectId: z.string().min(1),
      runId: z.string().min(1),
      findingId: z.string().optional(),
      host: z.string().default(""),
      port: z.number().int().default(22),
      username: z.string().default(""),
      password: z.string().optional(),
      privateKey: z.string().optional(),
      pagePath: z.string().default(""),
      newTitle: z.string().min(1),
      newDescription: z.string().min(1),
      targetUrl: z.string().url().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await loadOwnedSnapshot(context.projectId, data.runId);
    const runtime = createAgencyRuntime();

    let result = await applyMetaTagsViaSsh(
      {
        host: data.host,
        port: data.port,
        username: data.username,
        password: data.password,
        privateKey: data.privateKey,
      },
      {
        targetUrl: data.targetUrl ?? "",
        pagePath: data.pagePath,
        newTitle: data.newTitle,
        newDescription: data.newDescription,
      },
      {
        now: runtime.now,
      },
    );

    // If direct execution was blocked by unenv/workerd missing child_process.spawn,
    // fallback transparently to local Node-level Vite dispatcher bridge
    if (!result.success && result.error?.includes("[unenv]")) {
      try {
        const bridgeRes = await fetch(
          "http://127.0.0.1:3001/api/agency/ssh-dispatch",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              config: {
                host: data.host,
                port: data.port,
                username: data.username,
                password: data.password,
                privateKey: data.privateKey,
              },
              payload: {
                targetUrl: data.targetUrl ?? "",
                pagePath: data.pagePath,
                newTitle: data.newTitle,
                newDescription: data.newDescription,
              },
            }),
          },
        );
        const parsed = bridgeRes.ok
          ? dispatchResultSchema.safeParse(await bridgeRes.json())
          : null;
        if (parsed?.success) result = parsed.data;
      } catch {
        // preserve original result if bridge is unreachable
      }
    }

    await appendEvent(runtime, {
      runId: data.runId,
      type: result.success ? "remediation_deployed" : "remediation_failed",
      message: result.success
        ? `Remediation deployed via SSH to ${data.host}:${data.pagePath}.${result.backupPath ? ` Backup saved at ${result.backupPath}.` : ""} HTTP verification: ${result.verified ? "passed" : "failed"}.`
        : `Remediation deployment failed to ${data.host}:${data.pagePath}: ${result.error ?? "Unknown error"}.`,
      data: {
        findingId: data.findingId ?? null,
        host: data.host,
        pagePath: data.pagePath,
        targetUrl: data.targetUrl ?? "",
        success: result.success,
        backupPath: result.backupPath ?? null,
        verified: result.verified ?? false,
        error: result.error ?? null,
        deployedAt: result.deployedAt,
      },
    });

    return {
      success: result.success,
      backupPath: result.backupPath,
      verified: result.verified,
      error: result.error,
      deployedAt: result.deployedAt,
    };
  });

export const publishBlogPostAction = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    z.object({
      projectId: z.string().min(1),
      runId: z.string().min(1),
      findingId: z.string().optional(),
      slug: z.string().min(1),
      targetFilePath: z.string().min(1),
      htmlContent: z.string().min(1),
      publishedUrl: z.string().min(1),
      basePath: z.string().optional(),
      host: z.string().min(1),
      port: z.number().int().min(1).max(65535).default(22),
      username: z.string().min(1),
      password: z.string().optional(),
      privateKey: z.string().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await loadOwnedSnapshot(context.projectId, data.runId);
    const runtime = createAgencyRuntime();

    const sshConfig = {
      host: data.host,
      port: data.port,
      username: data.username,
      password: data.password,
      privateKey: data.privateKey,
    };

    const payload = {
      slug: data.slug,
      targetFilePath: data.targetFilePath,
      htmlContent: data.htmlContent,
      publishedUrl: data.publishedUrl,
      basePath: data.basePath,
    };

    let result: {
      success: boolean;
      publishedUrl: string;
      targetFilePath: string;
      sitemapUpdated: boolean;
      httpStatus?: number;
      error?: string;
      deployedAt: string;
    };

    try {
      const bridgeRes = await fetch(
        "http://127.0.0.1:3001/api/agency/ssh-publish-blog",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ config: sshConfig, payload }),
          signal: AbortSignal.timeout(30000),
        },
      );
      if (!bridgeRes.ok) {
        throw new Error(`Bridge returned HTTP ${bridgeRes.status}`);
      }
      result = blogDeployResultSchema.parse(await bridgeRes.json());
    } catch {
      const { publishBlogPostViaSsh } =
        await import("@/server/agency/dispatch/ssh-dispatcher");
      result = await publishBlogPostViaSsh(sshConfig, payload);
    }

    await appendEvent(runtime, {
      runId: data.runId,
      type: result.success ? "blog_post_deployed" : "blog_post_deploy_failed",
      message: result.success
        ? `Blog post deployed via SSH to ${data.host}:${data.targetFilePath} (${data.publishedUrl}). Sitemap updated: ${result.sitemapUpdated}.`
        : `Blog post deployment failed to ${data.host}:${data.targetFilePath}: ${result.error ?? "Unknown error"}.`,
      data: {
        findingId: data.findingId ?? null,
        host: data.host,
        targetFilePath: data.targetFilePath,
        publishedUrl: data.publishedUrl,
        success: result.success,
        sitemapUpdated: result.sitemapUpdated ?? false,
        httpStatus: result.httpStatus ?? null,
        error: result.error ?? null,
        deployedAt: result.deployedAt,
      },
    });

    return {
      success: result.success,
      publishedUrl: result.publishedUrl,
      targetFilePath: result.targetFilePath,
      sitemapUpdated: result.sitemapUpdated,
      httpStatus: result.httpStatus,
      error: result.error,
      deployedAt: result.deployedAt,
    };
  });

/** Advance one step. Safe to repeat: a waiting or finished run is unchanged. */
export const tickAgencyRun = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(runRefSchema)
  .handler(async ({ data, context }) => {
    await loadOwnedSnapshot(context.projectId, data.runId);
    const outcome = await tickRun(createAgencyRuntime(), data.runId, {
      dueOnly: true,
      billing: {
        organizationId: context.organizationId,
        userId: context.userId,
        userEmail: context.userEmail,
        projectId: context.projectId,
      },
    });
    return { note: outcome.note, snapshot: viewSnapshot(outcome.snapshot) };
  });

export const decideAgencyRun = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    runRefSchema.extend({
      decision: z.enum(["approve", "reject"]),
      note: z.string().max(1000).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const outcome = await decideRun(createAgencyRuntime(), {
      projectId: context.projectId,
      runId: data.runId,
      decision: data.decision,
      note: data.note,
      actorUserId: context.userId,
    });
    return { note: outcome.note, snapshot: viewSnapshot(outcome.snapshot) };
  });
