/**
 * Ingest a Common Crawl Domain/Host WebGraph slice into normalized backlink
 * domains & edges with reproducible in-house PageRank (0..100).
 *
 * Example:
 *   pnpm exec tsx scripts/ingest-common-crawl-graph.ts \
 *     --vertices ./vertices.txt.gz \
 *     --edges ./edges.txt.gz \
 *     --org org_123 \
 *     --target text-humanize.com \
 *     --output ./cc-import.json
 *
 * Pass --write-sqlite ./local.db to upsert directly into backlink_domains and
 * backlink_edges (respecting existing unique indexes without fabricating spam
 * scores or rel attributes).
 */

import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createClient } from "@libsql/client";
import {
  buildCommonCrawlImportRecords,
  parseEdgesText,
  parseVerticesText,
} from "../src/server/platform/datasets/commonCrawlGraph";

function readTextMaybeGzip(filePath: string): string {
  const raw = readFileSync(filePath);
  const bytes = filePath.toLowerCase().endsWith(".gz") ? gunzipSync(raw) : raw;
  return bytes.toString("utf8");
}

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

function printUsage() {
  console.log(
    [
      "Usage: tsx scripts/ingest-common-crawl-graph.ts --vertices <file> --edges <file> --org <orgId> [options]",
      "",
      "Options:",
      "  --target <domain>     Filter inbound edges to one apex/host domain",
      "  --limit <number>      Max edge records to emit (default: 500, max: 10000)",
      "  --no-reverse          Input vertices are already normal domains (not com.example)",
      "  --output <path>       Write normalized JSON bundle to file",
      "  --write-sqlite <path> Upsert rows into SQLite/libSQL backlink_domains & backlink_edges",
    ].join("\n"),
  );
}

async function writeToSqlite(
  dbPath: string,
  payload: ReturnType<typeof buildCommonCrawlImportRecords>,
) {
  const url = dbPath.startsWith("file:") ? dbPath : `file:${dbPath}`;
  const client = createClient({ url });
  try {
    for (const d of payload.domains) {
      await client.execute({
        sql: `INSERT INTO backlink_domains (id, organization_id, domain, source_id, domain_rating, confidence, first_seen_at, last_seen_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(organization_id, domain) DO UPDATE SET
                domain_rating = excluded.domain_rating,
                source_id = excluded.source_id,
                confidence = excluded.confidence,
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
      });
    }
    for (const e of payload.edges) {
      await client.execute({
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
      });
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

  const verticesPath = getArg(args, "--vertices");
  const edgesPath = getArg(args, "--edges");
  const organizationId = getArg(args, "--org");
  if (!verticesPath || !edgesPath || !organizationId) {
    printUsage();
    process.exitCode = 1;
    return;
  }

  const reverse = !args.includes("--no-reverse");
  const targetDomain = getArg(args, "--target");
  const limitRaw = getArg(args, "--limit");
  const limit = limitRaw ? Number.parseInt(limitRaw, 10) : 500;
  const outputPath = getArg(args, "--output");
  const sqlitePath = getArg(args, "--write-sqlite");

  const vertices = parseVerticesText(readTextMaybeGzip(verticesPath), {
    reverse,
  });
  const edges = parseEdgesText(readTextMaybeGzip(edgesPath));
  const payload = buildCommonCrawlImportRecords({
    organizationId,
    vertices,
    edges,
    targetDomain,
    limit: Number.isFinite(limit) ? limit : 500,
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
        verticesLoaded: vertices.size,
        edgesLoaded: edges.length,
        domainsEmitted: payload.domains.length,
        edgesEmitted: payload.edges.length,
        topDomains: payload.domains.slice(0, 10).map((d) => ({
          domain: d.domain,
          domainRating: d.domainRating,
        })),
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
