import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import { projects } from "./app.schema";

// ============================================================================
// Agency orchestration tables (Step 6 vertical slice)
// ============================================================================
//
// One row per objective the SEO Director accepted. A run is the unit an agent
// polls: it carries the status, the stage label, and the next action the
// scheduler should take. See docs/agency/STEP6-VERTICAL-SLICE.md.
export const agencyRuns = sqliteTable(
  "agency_runs",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    // What the Director was asked to achieve, in the requester's words.
    objective: text("objective").notNull(),
    // The URL the objective applies to. Audited later by the specialist.
    targetUrl: text("target_url").notNull(),
    status: text("status", {
      enum: [
        "planning",
        "awaiting_external",
        "running",
        "awaiting_approval",
        "completed",
        "failed",
      ],
    })
      .notNull()
      .default("planning"),
    // Human-readable stage label for status surfaces ("site_audit").
    stage: text("stage").notNull().default("planned"),
    // The next thing the scheduler should do, if anything.
    nextActionKind: text("next_action_kind"),
    nextActionAt: text("next_action_at"),
    // Director's closing summary: counts, top findings, recommended follow-ups.
    summaryJson: text("summary_json"),
    lastErrorCode: text("last_error_code"),
    lastErrorDetail: text("last_error_detail"),
    createdByUserId: text("created_by_user_id").notNull(),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(current_timestamp)`),
    completedAt: text("completed_at"),
  },
  (table) => [
    index("agency_runs_project_id_idx").on(table.projectId),
    index("agency_runs_status_idx").on(table.status),
  ],
);

// One row per unit of work the Director planned. `seq` fixes the order, and the
// unique index makes planning idempotent: a retried plan cannot duplicate a
// step.
export const agencyTasks = sqliteTable(
  "agency_tasks",
  {
    id: text("id").primaryKey(),
    runId: text("run_id")
      .notNull()
      .references(() => agencyRuns.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    // "site_audit" | "quality_review" | "director_review" today; the column is
    // plain text so a new task kind needs no migration.
    kind: text("kind").notNull(),
    status: text("status", {
      enum: [
        "pending",
        "running",
        "awaiting_external",
        "completed",
        "failed",
        "skipped",
      ],
    })
      .notNull()
      .default("pending"),
    // Task input (URL, page budget, ...) and the specialist's structured output.
    inputJson: text("input_json").notNull().default("{}"),
    outputJson: text("output_json"),
    // The id of the external artifact this task waits on (a site audit id).
    providerRef: text("provider_ref"),
    attempt: integer("attempt").notNull().default(0),
    errorCode: text("error_code"),
    startedAt: text("started_at"),
    finishedAt: text("finished_at"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    uniqueIndex("agency_tasks_run_seq_idx").on(table.runId, table.seq),
    index("agency_tasks_status_idx").on(table.status),
  ],
);

// A claim the run made, with the evidence that supports it. Findings are the
// only thing downstream steps read, so every one must point at its source: the
// audit id, the issue type, the counts, and a bounded sample of URLs.
export const agencyFindings = sqliteTable(
  "agency_findings",
  {
    id: text("id").primaryKey(),
    runId: text("run_id")
      .notNull()
      .references(() => agencyRuns.id, { onDelete: "cascade" }),
    taskId: text("task_id")
      .notNull()
      .references(() => agencyTasks.id, { onDelete: "cascade" }),
    // Where the claim came from ("audit_issue").
    kind: text("kind").notNull(),
    severity: text("severity", {
      enum: ["critical", "warning", "info"],
    })
      .notNull()
      .default("info"),
    title: text("title").notNull(),
    detail: text("detail"),
    // JSON: { auditId, issueType, count, sampleUrls, collectedAt, source }
    evidenceJson: text("evidence_json").notNull(),
    // Quality Controller outcome. Rejected findings are kept, never deleted.
    status: text("status", {
      enum: ["proposed", "validated", "rejected"],
    })
      .notNull()
      .default("proposed"),
    qcNote: text("qc_note"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    index("agency_findings_run_id_idx").on(table.runId),
    index("agency_findings_task_id_idx").on(table.taskId),
  ],
);

// Append-only trace: what ran, when, and what it decided. This is the workflow's
// own audit log and the thing a human reads when a run stalls.
export const agencyEvents = sqliteTable(
  "agency_events",
  {
    id: text("id").primaryKey(),
    runId: text("run_id")
      .notNull()
      .references(() => agencyRuns.id, { onDelete: "cascade" }),
    taskId: text("task_id").references(() => agencyTasks.id, {
      onDelete: "cascade",
    }),
    type: text("type").notNull(),
    message: text("message").notNull(),
    dataJson: text("data_json"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [index("agency_events_run_id_idx").on(table.runId)],
);

// Weekly autopilot for the Website check-up. A row means "check this project's
// site on a schedule"; deleting it turns the autopilot off. The scheduler
// claims a due row by moving next_check_at forward before starting the check,
// so a failing site moves on instead of being retried every five minutes.
export const checkupSchedules = sqliteTable(
  "checkup_schedules",
  {
    projectId: text("project_id")
      .primaryKey()
      .references(() => projects.id, { onDelete: "cascade" }),
    intervalDays: integer("interval_days").notNull().default(7),
    nextCheckAt: text("next_check_at").notNull(),
    lastAuditId: text("last_audit_id"),
    lastErrorCode: text("last_error_code"),
    enabledByUserId: text("enabled_by_user_id").notNull(),
    enabledByEmail: text("enabled_by_email").notNull().default(""),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(current_timestamp)`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [index("checkup_schedules_next_check_idx").on(table.nextCheckAt)],
);

// A WordPress site connected through the Site Check-up Connector plugin. The
// plugin's connection key is stored encrypted; the client never receives it.
export const wordpressConnections = sqliteTable("wordpress_connections", {
  projectId: text("project_id")
    .primaryKey()
    .references(() => projects.id, { onDelete: "cascade" }),
  siteUrl: text("site_url").notNull(),
  keyCiphertext: text("key_ciphertext").notNull(),
  seoPlugin: text("seo_plugin").notNull(),
  pluginVersion: text("plugin_version").notNull(),
  connectedByUserId: text("connected_by_user_id").notNull(),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(current_timestamp)`),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(current_timestamp)`),
});

// Every change applied through the connector, mirrored from the plugin's own
// history so the check-up can show it and offer undo.
export const wordpressChanges = sqliteTable(
  "wordpress_changes",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    pageUrl: text("page_url").notNull(),
    field: text("field", { enum: ["title", "description"] }).notNull(),
    beforeValue: text("before_value").notNull(),
    afterValue: text("after_value").notNull(),
    appliedByUserId: text("applied_by_user_id").notNull(),
    appliedAt: text("applied_at").notNull(),
    undoneAt: text("undone_at"),
  },
  (table) => [index("wordpress_changes_project_idx").on(table.projectId)],
);
