CREATE TABLE "credit_accounts" (
	"organization_id" text PRIMARY KEY NOT NULL,
	"available_credits" bigint DEFAULT 0 NOT NULL,
	"reserved_credits" bigint DEFAULT 0 NOT NULL,
	"lifetime_purchased" bigint DEFAULT 0 NOT NULL,
	"lifetime_granted" bigint DEFAULT 0 NOT NULL,
	"lifetime_consumed" bigint DEFAULT 0 NOT NULL,
	"updated_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL,
	CONSTRAINT "credit_accounts_available_nonneg" CHECK ("credit_accounts"."available_credits" >= 0),
	CONSTRAINT "credit_accounts_reserved_nonneg" CHECK ("credit_accounts"."reserved_credits" >= 0)
);
--> statement-breakpoint
CREATE TABLE "credit_ledger" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"event_type" text NOT NULL,
	"amount_credits" integer NOT NULL,
	"available_delta" integer NOT NULL,
	"reserved_delta" integer NOT NULL,
	"reference_type" text,
	"reference_id" text,
	"idempotency_key" text NOT NULL,
	"actor" text DEFAULT 'system' NOT NULL,
	"reason" text,
	"metadata_json" text DEFAULT '{}' NOT NULL,
	"created_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
--> statement-breakpoint
CREATE TABLE "credit_reservations" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"task_id" text,
	"reserved_credits" integer NOT NULL,
	"captured_credits" integer DEFAULT 0 NOT NULL,
	"released_credits" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"idempotency_key" text NOT NULL,
	"expires_at" text NOT NULL,
	"created_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL,
	"updated_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL,
	CONSTRAINT "credit_reservations_reserved_nonneg" CHECK ("credit_reservations"."reserved_credits" >= 0),
	CONSTRAINT "credit_reservations_captured_nonneg" CHECK ("credit_reservations"."captured_credits" >= 0),
	CONSTRAINT "credit_reservations_released_nonneg" CHECK ("credit_reservations"."released_credits" >= 0),
	CONSTRAINT "credit_reservations_totals_le_reserved" CHECK ("credit_reservations"."captured_credits" + "credit_reservations"."released_credits" <= "credit_reservations"."reserved_credits")
);
--> statement-breakpoint
CREATE TABLE "payment_events" (
	"id" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"external_event_id" text NOT NULL,
	"event_type" text NOT NULL,
	"organization_id" text,
	"occurred_at" text NOT NULL,
	"occurred_at_ms" bigint NOT NULL,
	"payload_hash" text NOT NULL,
	"payload_r2_key" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"error_message" text,
	"processed_at" text,
	"created_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_usage" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"task_id" text,
	"endpoint" text NOT NULL,
	"provider_id" text NOT NULL,
	"units" integer DEFAULT 1 NOT NULL,
	"provider_cost_usd_micros" bigint DEFAULT 0 NOT NULL,
	"compute_cost_usd_micros" bigint DEFAULT 0 NOT NULL,
	"billed_credits" bigint DEFAULT 0 NOT NULL,
	"billed_revenue_usd_micros" bigint DEFAULT 0 NOT NULL,
	"idempotency_key" text,
	"created_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"payment_event_id" text,
	"amount_credits" integer NOT NULL,
	"applied_credits" integer NOT NULL,
	"unrecovered_credits" integer DEFAULT 0 NOT NULL,
	"amount_cents" integer DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'EUR' NOT NULL,
	"direction" text NOT NULL,
	"reason" text NOT NULL,
	"actor" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"created_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settlement_retries" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text,
	"source" text NOT NULL,
	"payload_json" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"next_attempt_at" text NOT NULL,
	"last_error" text,
	"resolved_at" text,
	"created_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL,
	"updated_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
--> statement-breakpoint
CREATE TABLE "backlink_domains" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"domain" text NOT NULL,
	"source_id" text NOT NULL,
	"domain_rating" integer,
	"confidence" text DEFAULT 'low' NOT NULL,
	"first_seen_at" text NOT NULL,
	"last_seen_at" text NOT NULL,
	"updated_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
--> statement-breakpoint
CREATE TABLE "backlink_edges" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"target_domain" text NOT NULL,
	"source_domain" text NOT NULL,
	"source_url" text NOT NULL,
	"target_url" text NOT NULL,
	"anchor" text,
	"rel_attributes_json" text DEFAULT '[]' NOT NULL,
	"is_dofollow" boolean,
	"is_lost" boolean DEFAULT false NOT NULL,
	"is_broken" boolean DEFAULT false NOT NULL,
	"spam_score" integer,
	"source_id" text NOT NULL,
	"confidence" text DEFAULT 'low' NOT NULL,
	"first_seen_at" text NOT NULL,
	"last_seen_at" text NOT NULL,
	"updated_at" text DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') NOT NULL
);
--> statement-breakpoint
CREATE TABLE "backlink_observations" (
	"id" text PRIMARY KEY NOT NULL,
	"edge_id" text NOT NULL,
	"organization_id" text NOT NULL,
	"http_status" integer,
	"verified_live" boolean NOT NULL,
	"source_id" text NOT NULL,
	"observed_at" text NOT NULL,
	"raw_r2_key" text
);
--> statement-breakpoint
CREATE TABLE "rank_observations" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"query" text NOT NULL,
	"target_domain" text NOT NULL,
	"ranked_url" text,
	"position" integer,
	"search_engine" text DEFAULT 'google' NOT NULL,
	"market" text NOT NULL,
	"language" text NOT NULL,
	"location" text NOT NULL,
	"device" text NOT NULL,
	"result_depth" integer DEFAULT 10 NOT NULL,
	"source_id" text NOT NULL,
	"data_kind" text DEFAULT 'observed' NOT NULL,
	"observed_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "serp_observations" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text,
	"query" text NOT NULL,
	"search_engine" text DEFAULT 'google' NOT NULL,
	"market" text NOT NULL,
	"language" text NOT NULL,
	"location" text NOT NULL,
	"device" text NOT NULL,
	"result_depth" integer DEFAULT 10 NOT NULL,
	"source_id" text NOT NULL,
	"data_kind" text DEFAULT 'observed' NOT NULL,
	"observed_at" text NOT NULL,
	"results_json" text DEFAULT '[]' NOT NULL,
	"dataset_id" text
);
--> statement-breakpoint
ALTER TABLE "credit_accounts" ADD CONSTRAINT "credit_accounts_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_ledger" ADD CONSTRAINT "credit_ledger_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_reservations" ADD CONSTRAINT "credit_reservations_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_usage" ADD CONSTRAINT "provider_usage_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_event_id_payment_events_id_fk" FOREIGN KEY ("payment_event_id") REFERENCES "public"."payment_events"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backlink_domains" ADD CONSTRAINT "backlink_domains_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backlink_edges" ADD CONSTRAINT "backlink_edges_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backlink_observations" ADD CONSTRAINT "backlink_observations_edge_id_backlink_edges_id_fk" FOREIGN KEY ("edge_id") REFERENCES "public"."backlink_edges"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rank_observations" ADD CONSTRAINT "rank_observations_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "credit_ledger_org_idempotency_uidx" ON "credit_ledger" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "credit_ledger_org_created_idx" ON "credit_ledger" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "credit_ledger_ref_idx" ON "credit_ledger" USING btree ("reference_type","reference_id");--> statement-breakpoint
CREATE UNIQUE INDEX "credit_reservations_org_idempotency_uidx" ON "credit_reservations" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "credit_reservations_org_status_idx" ON "credit_reservations" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "credit_reservations_status_expires_idx" ON "credit_reservations" USING btree ("status","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_events_provider_ext_uidx" ON "payment_events" USING btree ("provider","external_event_id");--> statement-breakpoint
CREATE INDEX "payment_events_org_type_time_idx" ON "payment_events" USING btree ("organization_id","event_type","occurred_at_ms");--> statement-breakpoint
CREATE INDEX "payment_events_status_created_idx" ON "payment_events" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "provider_usage_org_idempotency_uidx" ON "provider_usage" USING btree ("organization_id","idempotency_key") WHERE "provider_usage"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "provider_usage_org_created_idx" ON "provider_usage" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "provider_usage_provider_created_idx" ON "provider_usage" USING btree ("provider_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "refunds_org_idempotency_uidx" ON "refunds" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "refunds_org_created_idx" ON "refunds" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "settlement_retries_due_idx" ON "settlement_retries" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE UNIQUE INDEX "backlink_domains_org_domain_uidx" ON "backlink_domains" USING btree ("organization_id","domain");--> statement-breakpoint
CREATE INDEX "backlink_domains_org_updated_idx" ON "backlink_domains" USING btree ("organization_id","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "backlink_edges_org_edge_uidx" ON "backlink_edges" USING btree ("organization_id","target_domain","source_url","target_url");--> statement-breakpoint
CREATE INDEX "backlink_edges_org_target_idx" ON "backlink_edges" USING btree ("organization_id","target_domain");--> statement-breakpoint
CREATE INDEX "backlink_edges_org_source_idx" ON "backlink_edges" USING btree ("organization_id","source_domain");--> statement-breakpoint
CREATE INDEX "backlink_obs_edge_time_idx" ON "backlink_observations" USING btree ("edge_id","observed_at");--> statement-breakpoint
CREATE INDEX "backlink_obs_org_time_idx" ON "backlink_observations" USING btree ("organization_id","observed_at");--> statement-breakpoint
CREATE INDEX "rank_obs_org_target_time_idx" ON "rank_observations" USING btree ("organization_id","target_domain","observed_at");--> statement-breakpoint
CREATE INDEX "rank_obs_query_dim_idx" ON "rank_observations" USING btree ("query","market","device","observed_at");--> statement-breakpoint
CREATE INDEX "serp_obs_lookup_idx" ON "serp_observations" USING btree ("query","market","device","observed_at");--> statement-breakpoint
CREATE INDEX "serp_obs_org_time_idx" ON "serp_observations" USING btree ("organization_id","observed_at");