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
ALTER TABLE "backlink_domains" ADD CONSTRAINT "backlink_domains_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backlink_edges" ADD CONSTRAINT "backlink_edges_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backlink_observations" ADD CONSTRAINT "backlink_observations_edge_id_backlink_edges_id_fk" FOREIGN KEY ("edge_id") REFERENCES "public"."backlink_edges"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rank_observations" ADD CONSTRAINT "rank_observations_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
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