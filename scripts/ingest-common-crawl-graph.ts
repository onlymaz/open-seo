/**
 * Stream a Common Crawl Domain/Host WebGraph slice (local plain/`.gz` files or
 * `https://` URLs) into normalized backlink domains & edges without `gunzipSync`.
 *
 * Example (local files):
 *   pnpm exec tsx scripts/ingest-common-crawl-graph.ts \
 *     --vertices ./vertices.txt.gz \
 *     --edges ./edges.txt.gz \
 *     --ranks ./ranks.txt.gz \
 *     --org org_123 \
 *     --target example.com \
 *     --output ./cc-import.json
 *
 * Pass --write-sqlite ./local.db to upsert directly into backlink_domains and
 * backlink_edges (never fabricating spam scores or rel attributes, and never
 * overwriting a known domain_rating with NULL).
 */

import { writeFileSync } from "node:fs";
import { createClient } from "@libsql/client";
import {
  streamCommonCrawlWebGraph,
  type StreamCommonCrawlResult,
} from "../src/server/platform/datasets/commonCrawlStream";

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

function getIntArg(args: string[], flag: string): number | undefined {
  const raw = getArg(args, flag);
  if (!raw) return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function printUsage() {
  console.log(
    [
      "Usage: tsx scripts/ingest-common-crawl-graph.ts --vertices <path|url> --edges <path|url> --org <orgId> [options]",
      "",
      "Options:",
      "  --ranks <path|url>         Optional *-domain-ranks.txt.gz for global PageRank scores",
      "  --target <domain>          Filter inbound edges to one apex/host domain",
      "  --limit <number>           Max edge records to emit (default: 500, max: 10000)",
      "  --max-vertices <number>    Max vertex entries held in RAM (default: 250000)",
      "  --max-edges <number>       Max full-slice edges for local PageRank (default: 500000)",
      "  --max-vertex-lines <num>   Stop streaming vertices after N lines (sampling)",
      "  --max-edge-lines <num>     Stop streaming edges after N lines (sampling)",
      "  --max-rank-lines <num>     Stop streaming ranks after N lines (sampling)",
      "  --no-reverse               Input vertices/ranks are already normal domains",
      "  --output <path>            Write normalized JSON bundle to file",
      "  --write-sqlite <path>      Upsert rows into SQLite/libSQL backlink_domains & backlink_edges",
    ].join("\n"),
  );
}

async function writeToSqlite(dbPath: string, payload: StreamCommonCrawlResult) {
  const url = dbPath.startsWith("file:") ? dbPath : `file:${dbPath}`;
  const client = createClient({ url });
  try {
    const statements = [
      ...payload.domains.map((d) => ({
        sql: `INSERT INTO backlink_domains (id, organization_id, domain, source_id, domain_rating, confidence, first_seen_at, last_seen_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(organization_id, domain) DO UPDATE SET
                domain_rating = COALESCE(excluded.domain_rating, backlink_domains.domain_rating),
                source_id = CASE WHEN excluded.domain_rating IS NOT NULL THEN excluded.source_id ELSE backlink_domains.source_id END,
                confidence = CASE WHEN excluded.domain_rating IS NOT NULL THEN excluded.confidence ELSE backlink_domains.confidence END,
                last_seen_at = excluded.last_seen_at,
                updated_at = excluded.updated_at`,
        args: [
          d.id,
          d.organizationId,
          d.domain,
          d.sourceId,
          d.domainRating,
          d.confidence,
          d.firstSeenAt,
          d.lastSeenAt,
          d.updatedAt,
        ],
      })),
      ...payload.edges.map((e) => ({
        sql: `INSERT INTO backlink_edges (id, organization_id, target_domain, source_domain, source_url, target_url, anchor, rel_attributes_json, is_dofollow, is_lost, is_broken, spam_score, source_id, confidence, first_seen_at, last_seen_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(organization_id, target_domain, source_url, target_url) DO UPDATE SET
                source_id = excluded.source_id,
                confidence = excluded.confidence,
                last_seen_at = excluded.last_seen_at,
                updated_at = excluded.updated_at`,
        args: [
          e.id,
          e.organizationId,
          e.targetDomain,
          e.sourceDomain,
          e.sourceUrl,
          e.targetUrl,
          e.anchor,
          e.relAttributesJson,
          null,
          0,
          0,
          null,
          e.sourceId,
          e.confidence,
          e.firstSeenAt,
          e.lastSeenAt,
          e.updatedAt,
        ],
      })),
    ];
    if (statements.length > 0) {
      await client.batch(statements, "write");
    }
  } finally {
    client.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printUsage();
    return;
  }

  const verticesSource = getArg(args, "--vertices");
  const edgesSource = getArg(args, "--edges");
  const organizationId = getArg(args, "--org");
  if (!verticesSource || !edgesSource || !organizationId) {
    printUsage();
    process.exitCode = 1;
    return;
  }

  const ranksSource = getArg(args, "--ranks");
  const outputPath = getArg(args, "--output");
  const sqlitePath = getArg(args, "--write-sqlite");

  const payload = await streamCommonCrawlWebGraph({
    organizationId,
    verticesSource,
    edgesSource,
    ranksSource,
    targetDomain: getArg(args, "--target"),
    reverse: !args.includes("--no-reverse"),
    limit: getIntArg(args, "--limit") ?? 500,
    maxVertices: getIntArg(args, "--max-vertices"),
    maxEdges: getIntArg(args, "--max-edges"),
    maxVertexLines: getIntArg(args, "--max-vertex-lines"),
    maxEdgeLines: getIntArg(args, "--max-edge-lines"),
    maxRankLines: getIntArg(args, "--max-rank-lines"),
  });

  if (outputPath) {
    writeFileSync(outputPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  }
  if (sqlitePath) {
    await writeToSqlite(sqlitePath, payload);
  }

  console.log(
    JSON.stringify(
      {
        sourceId: payload.sourceId,
        transformationVersion: payload.transformationVersion,
        stats: payload.stats,
        domainsEmitted: payload.domains.length,
        edgesEmitted: payload.edges.length,
        topDomains: payload.domains.slice(0, 10).map((d) => ({
          domain: d.domain,
          domainRating: d.domainRating,
        })),
        sampleTargets: Array.from(
          new Set(payload.edges.map((e) => e.targetDomain)),
        ).slice(0, 10),
        outputPath: outputPath ?? null,
        sqlitePath: sqlitePath ?? null,
      },
      null,
      2,
    ),
  );
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
