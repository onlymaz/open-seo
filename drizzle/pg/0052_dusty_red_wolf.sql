CREATE TABLE "wordpress_changes" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"page_url" text NOT NULL,
	"field" text NOT NULL,
	"before_value" text NOT NULL,
	"after_value" text NOT NULL,
	"applied_by_user_id" text NOT NULL,
	"applied_at" text NOT NULL,
	"undone_at" text
);
--> statement-breakpoint
CREATE TABLE "wordpress_connections" (
	"project_id" text PRIMARY KEY NOT NULL,
	"site_url" text NOT NULL,
	"key_ciphertext" text NOT NULL,
	"seo_plugin" text NOT NULL,
	"plugin_version" text NOT NULL,
	"connected_by_user_id" text NOT NULL,
	"created_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL,
	"updated_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wordpress_changes" ADD CONSTRAINT "wordpress_changes_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wordpress_connections" ADD CONSTRAINT "wordpress_connections_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wordpress_changes_project_idx" ON "wordpress_changes" USING btree ("project_id");