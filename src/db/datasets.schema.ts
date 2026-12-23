import { sql } from "drizzle-orm";
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { organization } from "./better-auth-schema";

// Relational backlink domain authority nodes (replaces ad-hoc R2 JSON arrays).
// Unknown metrics MUST stay NULL; never coerce unavailable DR/spam to 0.
export const backlinkDomains = sqliteTable(
  "backlink_domains",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    domain: text("domain").notNull(),
    sourceId: text("source_id").notNull(),
    domainRating: integer("domain_rating"),
    confidence: text("confidence", { enum: ["high", "medium", "low"] })
      .notNull()
      .default("low"),
    firstSeenAt: text("first_seen_at").notNull(),
    lastSeenAt: text("last_seen_at").notNull(),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    uniqueIndex("backlink_domains_org_domain_uidx").on(
      table.organizationId,
      table.domain,
    ),
    index("backlink_domains_org_updated_idx").on(
      table.organizationId,
      table.updatedAt,
    ),
  ],
);

// Relational directed backlink edges seeded from customer imports, verified
// live HTTP checks, and first-party site-audit discoveries.
export const backlinkEdges = sqliteTable(
  "backlink_edges",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    targetDomain: text("target_domain").notNull(),
    sourceDomain: text("source_domain").notNull(),
    sourceUrl: text("source_url").notNull(),
    targetUrl: text("target_url").notNull(),
    anchor: text("anchor"),
    relAttributesJson: text("rel_attributes_json").notNull().default("[]"),
    isDofollow: integer("is_dofollow", { mode: "boolean" }),
    isLost: integer("is_lost", { mode: "boolean" }).notNull().default(false),
    isBroken: integer("is_broken", { mode: "boolean" })
      .notNull()
      .default(false),
    spamScore: integer("spam_score"),
    sourceId: text("source_id").notNull(),
    confidence: text("confidence", { enum: ["high", "medium", "low"] })
      .notNull()
      .default("low"),
    firstSeenAt: text("first_seen_at").notNull(),
    lastSeenAt: text("last_seen_at").notNull(),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (table) => [
    uniqueIndex("backlink_edges_org_edge_uidx").on(
      table.organizationId,
      table.targetDomain,
      table.sourceUrl,
      table.targetUrl,
    ),
    index("backlink_edges_org_target_idx").on(
      table.organizationId,
      table.targetDomain,
    ),
    index("backlink_edges_org_source_idx").on(
      table.organizationId,
      table.sourceDomain,
    ),
  ],
);

// Append-only verification observations linked to backlink_edges.
export const backlinkObservations = sqliteTable(
  "backlink_observations",
  {
    id: text("id").primaryKey(),
    edgeId: text("edge_id")
      .notNull()
      .references(() => backlinkEdges.id, { onDelete: "cascade" }),
    organizationId: text("organization_id").notNull(),
    httpStatus: integer("http_status"),
    verifiedLive: integer("verified_live", { mode: "boolean" }).notNull(),
    sourceId: text("source_id").notNull(),
    observedAt: text("observed_at").notNull(),
    rawR2Key: text("raw_r2_key"),
  },
  (table) => [
    index("backlink_obs_edge_time_idx").on(table.edgeId, table.observedAt),
    index("backlink_obs_org_time_idx").on(
      table.organizationId,
      table.observedAt,
    ),
  ],
);

// Explicit-dimension SERP observations separating observed vs modeled data.
export const serpObservations = sqliteTable(
  "serp_observations",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id"),
    query: text("query").notNull(),
    searchEngine: text("search_engine").notNull().default("google"),
    market: text("market").notNull(),
    language: text("language").notNull(),
    location: text("location").notNull(),
    device: text("device", { enum: ["desktop", "mobile"] }).notNull(),
    resultDepth: integer("result_depth").notNull().default(10),
    sourceId: text("source_id").notNull(),
    dataKind: text("data_kind", { enum: ["observed", "modeled"] })
      .notNull()
      .default("observed"),
    observedAt: text("observed_at").notNull(),
    resultsJson: text("results_json").notNull().default("[]"),
    datasetId: text("dataset_id"),
  },
  (table) => [
    index("serp_obs_lookup_idx").on(
      table.query,
      table.market,
      table.device,
      table.observedAt,
    ),
    index("serp_obs_org_time_idx").on(table.organizationId, table.observedAt),
  ],
);

// Explicit-dimension rank tracking observations. NULL position means not found
// within `result_depth` (never substitute 0 or 999).
export const rankObservations = sqliteTable(
  "rank_observations",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    query: text("query").notNull(),
    targetDomain: text("target_domain").notNull(),
    rankedUrl: text("ranked_url"),
    position: integer("position"),
    searchEngine: text("search_engine").notNull().default("google"),
    market: text("market").notNull(),
    language: text("language").notNull(),
    location: text("location").notNull(),
    device: text("device", { enum: ["desktop", "mobile"] }).notNull(),
    resultDepth: integer("result_depth").notNull().default(10),
    sourceId: text("source_id").notNull(),
    dataKind: text("data_kind", { enum: ["observed", "modeled"] })
      .notNull()
      .default("observed"),
    observedAt: text("observed_at").notNull(),
  },
  (table) => [
    index("rank_obs_org_target_time_idx").on(
      table.organizationId,
      table.targetDomain,
      table.observedAt,
    ),
    index("rank_obs_query_dim_idx").on(
      table.query,
      table.market,
      table.device,
      table.observedAt,
    ),
  ],
);
