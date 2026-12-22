CREATE TABLE "api_key_scopes" (
	"api_key_id" text NOT NULL,
	"scope" text NOT NULL,
	"created_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL,
	CONSTRAINT "api_key_scopes_api_key_id_scope_pk" PRIMARY KEY("api_key_id","scope")
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text,
	"actor_user_id" text,
	"actor_api_key_id" text,
	"action" text NOT NULL,
	"resource_type" text NOT NULL,
	"resource_id" text,
	"metadata_json" text DEFAULT '{}' NOT NULL,
	"request_id" text,
	"ip_hash" text,
	"created_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_limit_buckets" (
	"bucket_key" text NOT NULL,
	"window_start_ms" bigint NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"expires_at_ms" bigint NOT NULL,
	CONSTRAINT "rate_limit_buckets_bucket_key_window_start_ms_pk" PRIMARY KEY("bucket_key","window_start_ms")
);
--> statement-breakpoint
CREATE TABLE "tenant_monthly_usage" (
	"organization_id" text NOT NULL,
	"month" text NOT NULL,
	"used_calls" integer DEFAULT 0 NOT NULL,
	"last_call_at" text,
	"updated_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL,
	CONSTRAINT "tenant_monthly_usage_organization_id_month_pk" PRIMARY KEY("organization_id","month")
);
--> statement-breakpoint
CREATE TABLE "tenant_policies" (
	"organization_id" text PRIMARY KEY NOT NULL,
	"client_name" text,
	"client_email" text,
	"plan_id" text,
	"plan_name" text DEFAULT 'Agency Plan' NOT NULL,
	"price_per_user_eur" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"monthly_quota" integer,
	"allow_shared_agency_key" boolean DEFAULT true NOT NULL,
	"payment_link_url" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"pending_upgrade_plan_id" text,
	"pending_upgrade_plan_name" text,
	"pending_upgrade_requested_at" text,
	"encrypted_dataforseo_key" text,
	"dataforseo_key_id" text,
	"dataforseo_key_hint" text,
	"updated_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
--> statement-breakpoint
ALTER TABLE "api_key_scopes" ADD CONSTRAINT "api_key_scopes_api_key_id_apikey_id_fk" FOREIGN KEY ("api_key_id") REFERENCES "public"."apikey"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_monthly_usage" ADD CONSTRAINT "tenant_monthly_usage_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_policies" ADD CONSTRAINT "tenant_policies_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_key_scopes_key_idx" ON "api_key_scopes" USING btree ("api_key_id");--> statement-breakpoint
CREATE INDEX "audit_logs_org_created_idx" ON "audit_logs" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_action_created_idx" ON "audit_logs" USING btree ("action","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_actor_api_key_idx" ON "audit_logs" USING btree ("actor_api_key_id");--> statement-breakpoint
CREATE INDEX "rate_limit_buckets_expires_idx" ON "rate_limit_buckets" USING btree ("expires_at_ms");