import { z } from "zod";
import { AppError } from "@/server/lib/errors";
import { mcpResponse } from "@/server/mcp/formatters";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { buildDashboardUrl } from "@/server/mcp/urls";
import {
  decideRun,
  getSnapshot,
  jsonObjectSchema,
  parseJsonWithSchema,
  runObjective,
  tickRun,
} from "@/server/agency";
import { createAgencyRuntime } from "@/server/agency/runtime";
import type { AgencyRun, AgencyRunSnapshot as Snapshot } from "@/server/agency";
import { BRAND_NAME } from "@/shared/brand";

// The agency slice's MCP surface: start an objective, advance it, read it back.
// Every tool is project-scoped so the existing project authorization is the
// only access control needed.
//
// These tools never publish content and never send email or messages. A run
// stops at "awaiting_approval" and says so.

type StartRunArgs = {
  projectId: string;
  objective: string;
  url?: string;
  maxPages?: number;
};

type RunArgs = { projectId: string; runId: string };

type ListRunsArgs = { projectId: string; limit?: number };

const runSchema = z
  .object({
    id: z.string(),
    projectId: z.string(),
    objective: z.string(),
    targetUrl: z.string(),
    status: z.string(),
    stage: z.string(),
    nextActionKind: z.string().nullable(),
    nextActionAt: z.string().nullable(),
    summary: z.looseObject({}).nullable(),
    lastErrorCode: z.string().nullable(),
    lastErrorDetail: z.string().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
    completedAt: z.string().nullable(),
  })
  .passthrough();

const taskSchema = z
  .object({
    id: z.string(),
    seq: z.number(),
    kind: z.string(),
    status: z.string(),
    providerRef: z.string().nullable(),
    attempt: z.number(),
    errorCode: z.string().nullable(),
    outcome: z.looseObject({}).nullable(),
    startedAt: z.string().nullable(),
    finishedAt: z.string().nullable(),
  })
  .passthrough();

const findingSchema = z
  .object({
    id: z.string(),
    severity: z.string(),
    title: z.string(),
    status: z.string(),
    evidence: z.looseObject({}).nullable(),
    qcNote: z.string().nullable(),
  })
  .passthrough();

const eventSchema = z
  .object({
    type: z.string(),
    message: z.string(),
    taskId: z.string().nullable(),
    createdAt: z.string(),
  })
  .passthrough();

const snapshotOutput = z
  .object({
    run: runSchema,
    tasks: z.array(taskSchema),
    findings: z.array(findingSchema),
    events: z.array(eventSchema),
    ...optionalMetaOutputSchema,
  })
  .passthrough();

function parseJson(raw: string | null): Record<string, unknown> | null {
  return raw ? parseJsonWithSchema(raw, jsonObjectSchema) : null;
}

/**
 * The wire shape. Timestamps stay ISO strings; parsed JSON fields are exposed as
 * objects so an agent does not have to parse strings twice.
 */
function serialize(snapshot: Snapshot) {
  return {
    run: {
      ...snapshot.run,
      summary: parseJson(snapshot.run.summaryJson),
    },
    tasks: snapshot.tasks.map((task) => ({
      ...task,
      outcome: parseJson(task.outputJson),
    })),
    findings: snapshot.findings.map((finding) => ({
      ...finding,
      evidence: parseJson(finding.evidenceJson),
    })),
    events: snapshot.events,
  };
}

function summarizeRun(run: AgencyRun): string {
  const next = run.nextActionKind
    ? ` Next action: ${run.nextActionKind}${run.nextActionAt ? ` at ${run.nextActionAt}` : ""}.`
    : "";
  return `Run ${run.id}: ${run.status} (stage ${run.stage}) for ${run.targetUrl}.${next}`;
}

/** The text block: what a human reading the tool result needs, nothing more. */
function render(snapshot: Snapshot): string {
  const lines = [summarizeRun(snapshot.run)];
  const findings = snapshot.findings;
  if (findings.length > 0) {
    const validated = findings.filter((f) => f.status === "validated").length;
    const rejected = findings.filter((f) => f.status === "rejected").length;
    lines.push(
      `Findings: ${findings.length} (${validated} validated, ${rejected} rejected).`,
    );
    for (const finding of findings.slice(0, 8)) {
      lines.push(
        `- [${finding.severity}] ${finding.title} — ${finding.status}${finding.qcNote ? ` (${finding.qcNote})` : ""}`,
      );
    }
    if (findings.length > 8) lines.push(`- … ${findings.length - 8} more`);
  } else {
    lines.push("Findings: none yet.");
  }
  if (snapshot.run.summaryJson) {
    const summary = parseJson(snapshot.run.summaryJson);
    if (summary && Array.isArray(summary.recommendedNextActions)) {
      lines.push("Recommended next actions (not executed):");
      for (const action of summary.recommendedNextActions) {
        lines.push(`- ${String(action)}`);
      }
    }
  }
  const lastEvent = snapshot.events.at(-1);
  if (lastEvent)
    lines.push(`Last event: ${lastEvent.type} — ${lastEvent.message}`);
  lines.push(
    snapshot.run.status === "awaiting_approval"
      ? "This run published nothing and sent no external message. It waits for a human: use agency_decide_run to approve or reject it."
      : "This run published nothing and sent no external message.",
  );
  return lines.join("\n");
}

export const agencyStartRunTool = {
  name: "agency_start_run",
  config: {
    title: "Start an SEO agency run",
    description: `Give the SEO Director a website and an objective. It validates both, plans an ordered task list (site audit → quality review → director review), and begins the first step. The site audit is an existing ${BRAND_NAME} crawl: it fetches the live site, so it is not free of time. The run stops at awaiting_approval; it never publishes content or sends email. Use agency_get_run or agency_tick_run to follow it.`,
    inputSchema: {
      projectId: z.string().describe("Project id from list_projects."),
      objective: z
        .string()
        .min(1)
        .describe(
          'What the run should achieve, e.g. "Audit the homepage and tell me what blocks indexing."',
        ),
      url: z
        .string()
        .optional()
        .describe(
          "Target URL to audit. Defaults to the project's domain over https.",
        ),
      maxPages: z
        .number()
        .int()
        .min(10)
        .max(200)
        .optional()
        .describe("Page budget for the audit (10-200, default 50)."),
    },
    outputSchema: snapshotOutput,
    annotations: {
      // Starts a real crawl and writes rows. Not destructive, but not a read.
      readOnlyHint: false,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: StartRunArgs, context) => {
    const target =
      args.url?.trim() ||
      (context.project.domain
        ? `https://${context.project.domain}`
        : undefined);
    if (!target) {
      throw new AppError(
        "VALIDATION_ERROR",
        "This project has no domain. Pass a url to audit.",
      );
    }

    const outcome = await runObjective(createAgencyRuntime(), {
      projectId: args.projectId,
      objective: args.objective,
      targetUrl: target,
      actorUserId: context.auth.userId,
      maxPages: args.maxPages,
      billing: context.billing,
      // Plan, start the crawl, check it once. The rest belongs to the scheduler.
      maxSteps: 3,
    });

    return mcpResponse({
      text: `${outcome.note}\n\n${render(outcome.snapshot)}`,
      meta: {
        url: buildDashboardUrl(context.baseUrl, `/p/${args.projectId}`),
        projectId: args.projectId,
      },
      structuredContent: serialize(outcome.snapshot),
    });
  }),
};

export const agencyTickRunTool = {
  name: "agency_tick_run",
  config: {
    title: "Advance an agency run",
    description:
      "Advance one agency run by exactly one step: start or poll the site audit, run the quality review, or record the Director's summary. Safe to call repeatedly — a finished or waiting run is returned unchanged. Nothing is published.",
    inputSchema: {
      projectId: z.string().describe("Project the run belongs to."),
      runId: z.string().describe("Run id from agency_start_run."),
    },
    outputSchema: snapshotOutput,
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: RunArgs, context) => {
    const snapshot = await getSnapshot(createAgencyRuntime(), args.runId);
    if (snapshot.run.projectId !== args.projectId) {
      throw new AppError("NOT_FOUND", "Agency run not found in this project.");
    }
    const outcome = await tickRun(createAgencyRuntime(), args.runId, {
      billing: context.billing,
    });
    return mcpResponse({
      text: `${outcome.note}\n\n${render(outcome.snapshot)}`,
      meta: {
        url: buildDashboardUrl(context.baseUrl, `/p/${args.projectId}`),
        projectId: args.projectId,
      },
      structuredContent: serialize(outcome.snapshot),
    });
  }),
};

export const agencyGetRunTool = {
  name: "agency_get_run",
  config: {
    title: "Get an agency run",
    description:
      "Read one agency run: status, planned tasks, findings with their evidence and quality verdict, and the event log. Uses no credits and changes nothing.",
    inputSchema: {
      projectId: z.string().describe("Project the run belongs to."),
      runId: z.string().describe("Run id from agency_start_run."),
    },
    outputSchema: snapshotOutput,
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: RunArgs, context) => {
    const snapshot = await getSnapshot(createAgencyRuntime(), args.runId);
    if (snapshot.run.projectId !== args.projectId) {
      throw new AppError("NOT_FOUND", "Agency run not found in this project.");
    }
    return mcpResponse({
      text: render(snapshot),
      meta: {
        url: buildDashboardUrl(
          context.baseUrl,
          `/p/${args.projectId}?agencyRun=${args.runId}`,
        ),
        projectId: args.projectId,
      },
      structuredContent: serialize(snapshot),
    });
  }),
};

type DecideRunArgs = {
  projectId: string;
  runId: string;
  decision: "approve" | "reject";
  note?: string;
};

export const agencyDecideRunTool = {
  name: "agency_decide_run",
  config: {
    title: "Approve or reject an agency run",
    description:
      "Record a human decision on an agency run that is awaiting approval. Approving accepts the findings and closes the run; it executes nothing, publishes nothing, and sends nothing. Rejecting closes the run with a required note explaining why. A run can be decided once. Until a run is decided, a new run for the same site reuses it instead of auditing again. Only call this when the user has explicitly told you their decision.",
    inputSchema: {
      projectId: z.string().describe("Project the run belongs to."),
      runId: z.string().describe("Run id from agency_start_run."),
      decision: z.enum(["approve", "reject"]).describe("The user's decision."),
      note: z
        .string()
        .max(1000)
        .optional()
        .describe("Why. Required when rejecting."),
    },
    outputSchema: snapshotOutput,
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      destructiveHint: false,
      idempotentHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: DecideRunArgs, context) => {
    const outcome = await decideRun(createAgencyRuntime(), {
      projectId: args.projectId,
      runId: args.runId,
      decision: args.decision,
      note: args.note,
      actorUserId: context.auth.userId,
    });
    return mcpResponse({
      text: `${outcome.note}\n\n${render(outcome.snapshot)}`,
      meta: {
        url: buildDashboardUrl(context.baseUrl, `/p/${args.projectId}`),
        projectId: args.projectId,
      },
      structuredContent: serialize(outcome.snapshot),
    });
  }),
};

export const agencyListRunsTool = {
  name: "agency_list_runs",
  config: {
    title: "List agency runs",
    description:
      "List recent agency runs for a project, newest first, with status and the next scheduled action. Uses no credits and changes nothing.",
    inputSchema: {
      projectId: z.string().describe("Project id from list_projects."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(50)
        .optional()
        .describe("How many runs to return (default 10)."),
    },
    outputSchema: z
      .object({
        runs: z.array(runSchema),
        ...optionalMetaOutputSchema,
      })
      .passthrough(),
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: ListRunsArgs, context) => {
    const runtime = createAgencyRuntime();
    const runs = await runtime.store.listRuns(args.projectId, args.limit ?? 10);
    const lines =
      runs.length === 0
        ? [
            "No agency runs yet. Use agency_start_run with the site and an objective.",
          ]
        : runs.map(
            (run) =>
              `- ${run.id}  ${run.status}  ${run.targetUrl}  next:${run.nextActionKind ?? "none"}`,
          );
    return mcpResponse({
      text: `Agency runs (${runs.length}):\n${lines.join("\n")}`,
      meta: {
        url: buildDashboardUrl(context.baseUrl, `/p/${args.projectId}`),
        projectId: args.projectId,
      },
      structuredContent: {
        runs: runs.map((run) => ({
          ...run,
          summary: parseJson(run.summaryJson),
        })),
      },
    });
  }),
};
