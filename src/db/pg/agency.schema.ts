import { sql } from "drizzle-orm";
import {
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { projects } from "./app.schema";

// Postgres mirror of src/db/agency.schema.ts. Kept structurally identical: the
// provider-aware `db` handle types Postgres as the SQLite schema
// (schema-parity.test.ts enforces it).
const isoNow = sql`to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

// ============================================================================
// Agency orchestration tables (Step 6 vertical slice)
// ============================================================================
export const agencyRuns = pgTable(
  "agency_runs",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    objective: text("objective").notNull(),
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
    stage: text("stage").notNull().default("planned"),
    nextActionKind: text("next_action_kind"),
    nextActionAt: text("next_action_at"),
    summaryJson: text("summary_json"),
    lastErrorCode: text("last_error_code"),
    lastErrorDetail: text("last_error_detail"),
    createdByUserId: text("created_by_user_id").notNull(),
    createdAt: text("created_at").notNull().default(isoNow),
    updatedAt: text("updated_at").notNull().default(isoNow),
    completedAt: text("completed_at"),
  },
  (table) => [
    index("agency_runs_project_id_idx").on(table.projectId),
    index("agency_runs_status_idx").on(table.status),
  ],
);

export const agencyTasks = pgTable(
  "agency_tasks",
  {
    id: text("id").primaryKey(),
    runId: text("run_id")
      .notNull()
      .references(() => agencyRuns.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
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
    inputJson: text("input_json").notNull().default("{}"),
    outputJson: text("output_json"),
    providerRef: text("provider_ref"),
    attempt: integer("attempt").notNull().default(0),
    errorCode: text("error_code"),
    startedAt: text("started_at"),
    finishedAt: text("finished_at"),
    createdAt: text("created_at").notNull().default(isoNow),
  },
  (table) => [
    uniqueIndex("agency_tasks_run_seq_idx").on(table.runId, table.seq),
    index("agency_tasks_status_idx").on(table.status),
  ],
);

export const agencyFindings = pgTable(
  "agency_findings",
  {
    id: text("id").primaryKey(),
    runId: text("run_id")
      .notNull()
      .references(() => agencyRuns.id, { onDelete: "cascade" }),
    taskId: text("task_id")
      .notNull()
      .references(() => agencyTasks.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    severity: text("severity", {
      enum: ["critical", "warning", "info"],
    })
      .notNull()
      .default("info"),
    title: text("title").notNull(),
    detail: text("detail"),
    evidenceJson: text("evidence_json").notNull(),
    status: text("status", {
      enum: ["proposed", "validated", "rejected"],
    })
      .notNull()
      .default("proposed"),
    qcNote: text("qc_note"),
    createdAt: text("created_at").notNull().default(isoNow),
  },
  (table) => [
    index("agency_findings_run_id_idx").on(table.runId),
    index("agency_findings_task_id_idx").on(table.taskId),
  ],
);

export const agencyEvents = pgTable(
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
    createdAt: text("created_at").notNull().default(isoNow),
  },
  (table) => [index("agency_events_run_id_idx").on(table.runId)],
);

export const checkupSchedules = pgTable(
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
    createdAt: text("created_at").notNull().default(isoNow),
    updatedAt: text("updated_at").notNull().default(isoNow),
  },
  (table) => [index("checkup_schedules_next_check_idx").on(table.nextCheckAt)],
);

export const wordpressConnections = pgTable("wordpress_connections", {
  projectId: text("project_id")
    .primaryKey()
    .references(() => projects.id, { onDelete: "cascade" }),
  siteUrl: text("site_url").notNull(),
  keyCiphertext: text("key_ciphertext").notNull(),
  seoPlugin: text("seo_plugin").notNull(),
  pluginVersion: text("plugin_version").notNull(),
  connectedByUserId: text("connected_by_user_id").notNull(),
  createdAt: text("created_at").notNull().default(isoNow),
  updatedAt: text("updated_at").notNull().default(isoNow),
});

export const wordpressChanges = pgTable(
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
