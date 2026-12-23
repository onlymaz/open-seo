import { z } from "zod";
import { CC_WEBGRAPH_SOURCE_ID } from "@/server/platform/datasets/commonCrawlGraph";
import type { BacklinksRowsPageResult } from "./backlinksOverviewSchema";

type BacklinkRow = BacklinksRowsPageResult["rows"][number];

const relArraySchema = z.array(z.string());

function parseRelAttributes(raw: string): string[] {
  try {
    const parsed = relArraySchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

/**
 * Loads normalized edges from `backlink_edges` joined with `backlink_domains`
 * (including `common-crawl/webgraph` rows). Never fabricates missing `spamScore`,
 * `isDofollow`, or `domainRating`.
 */
export async function readBacklinkGraphRows(
  organizationId: string,
  targetApex: string,
  limit = 500,
): Promise<BacklinkRow[]> {
  try {
    const { BacklinkGraphRepository } =
      await import("@/server/platform/datasets/BacklinkGraphRepository");
    const joined = await BacklinkGraphRepository.listEdgesWithDomainsForTarget(
      organizationId,
      targetApex,
      limit,
    );
    return joined.map(({ edge, domainRating }) => {
      const dr = typeof domainRating === "number" ? domainRating : null;
      return {
        domainFrom: edge.sourceDomain,
        urlFrom: edge.sourceUrl,
        urlTo: edge.targetUrl,
        anchor: edge.anchor,
        itemType:
          edge.sourceId === CC_WEBGRAPH_SOURCE_ID ? "webgraph" : "anchor",
        isDofollow: edge.isDofollow,
        relAttributes: parseRelAttributes(edge.relAttributesJson),
        rank: dr,
        domainFromRank: dr,
        pageFromRank: null,
        spamScore: edge.spamScore,
        firstSeen: edge.firstSeenAt,
        lastSeen: edge.lastSeenAt,
        isLost: edge.isLost,
        isBroken: edge.isBroken,
        linksCount: 1,
        sourceId: edge.sourceId,
        confidence: edge.confidence,
      };
    });
  } catch (error) {
    if (process.env.NODE_ENV !== "test") {
      console.warn("backlinks.graph-read.skipped", error);
    }
    return [];
  }
}
