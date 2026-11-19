CREATE TABLE "checkup_schedules" (
	"project_id" text PRIMARY KEY NOT NULL,
	"interval_days" integer DEFAULT 7 NOT NULL,
	"next_check_at" text NOT NULL,
	"last_audit_id" text,
	"last_error_code" text,
	"enabled_by_user_id" text NOT NULL,
	"enabled_by_email" text DEFAULT '' NOT NULL,
	"created_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL,
	"updated_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
--> statement-breakpoint
ALTER TABLE "checkup_schedules" ADD CONSTRAINT "checkup_schedules_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "checkup_schedules_next_check_idx" ON "checkup_schedules" USING btree ("next_check_at");