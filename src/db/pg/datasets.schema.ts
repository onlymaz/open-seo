import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organization } from "./better-auth-schema";

// Postgres mirror of src/db/datasets.schema.ts (guarded by schema-parity.test.ts).
const isoNow = sql`to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export const backlinkDomains = pgTable(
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
    updatedAt: text("updated_at").notNull().default(isoNow),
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

export const backlinkEdges = pgTable(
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
    isDofollow: boolean("is_dofollow"),
    isLost: boolean("is_lost").notNull().default(false),
    isBroken: boolean("is_broken").notNull().default(false),
    spamScore: integer("spam_score"),
    sourceId: text("source_id").notNull(),
    confidence: text("confidence", { enum: ["high", "medium", "low"] })
      .notNull()
      .default("low"),
    firstSeenAt: text("first_seen_at").notNull(),
    lastSeenAt: text("last_seen_at").notNull(),
    updatedAt: text("updated_at").notNull().default(isoNow),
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

export const backlinkObservations = pgTable(
  "backlink_observations",
  {
    id: text("id").primaryKey(),
    edgeId: text("edge_id")
      .notNull()
      .references(() => backlinkEdges.id, { onDelete: "cascade" }),
    organizationId: text("organization_id").notNull(),
    httpStatus: integer("http_status"),
    verifiedLive: boolean("verified_live").notNull(),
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

export const serpObservations = pgTable(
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

export const rankObservations = pgTable(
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
