import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  backlinkDomains,
  backlinkEdges,
  backlinkObservations,
} from "@/db/schema";

interface BacklinkEdgeUpsertInput {
  organizationId: string;
  targetDomain: string;
  sourceDomain: string;
  sourceUrl: string;
  targetUrl: string;
  anchor: string | null;
  relAttributes: string[];
  isDofollow: boolean | null;
  isLost: boolean;
  isBroken: boolean;
  spamScore: number | null;
  domainRating: number | null;
  sourceId: string;
  confidence: "high" | "medium" | "low";
  observedAt?: string;
  httpStatus?: number | null;
  verifiedLive?: boolean;
  rawR2Key?: string | null;
}

export const BacklinkGraphRepository = {
  async upsertEdgeAndObservation(input: BacklinkEdgeUpsertInput) {
    const observedAt = input.observedAt ?? new Date().toISOString();
    const targetDomain = input.targetDomain.trim().toLowerCase();
    const sourceDomain = input.sourceDomain.trim().toLowerCase();

    await db
      .insert(backlinkDomains)
      .values({
        id: `bld_${crypto.randomUUID()}`,
        organizationId: input.organizationId,
        domain: sourceDomain,
        sourceId: input.sourceId,
        domainRating: input.domainRating,
        confidence: input.confidence,
        firstSeenAt: observedAt,
        lastSeenAt: observedAt,
        updatedAt: observedAt,
      })
      .onConflictDoUpdate({
        target: [backlinkDomains.organizationId, backlinkDomains.domain],
        set: {
          // Never overwrite a known DR with null; never coerce null to 0.
          domainRating:
            input.domainRating !== null
              ? input.domainRating
              : sql`${backlinkDomains.domainRating}`,
          sourceId:
            input.domainRating !== null
              ? input.sourceId
              : sql`${backlinkDomains.sourceId}`,
          lastSeenAt: observedAt,
          updatedAt: observedAt,
        },
      });

    const [edge] = await db
      .insert(backlinkEdges)
      .values({
        id: `ble_${crypto.randomUUID()}`,
        organizationId: input.organizationId,
        targetDomain,
        sourceDomain,
        sourceUrl: input.sourceUrl,
        targetUrl: input.targetUrl,
        anchor: input.anchor,
        relAttributesJson: JSON.stringify(input.relAttributes),
        isDofollow: input.isDofollow,
        isLost: input.isLost,
        isBroken: input.isBroken,
        spamScore: input.spamScore,
        sourceId: input.sourceId,
        confidence: input.confidence,
        firstSeenAt: observedAt,
        lastSeenAt: observedAt,
        updatedAt: observedAt,
      })
      .onConflictDoUpdate({
        target: [
          backlinkEdges.organizationId,
          backlinkEdges.targetDomain,
          backlinkEdges.sourceUrl,
          backlinkEdges.targetUrl,
        ],
        set: {
          anchor: input.anchor,
          relAttributesJson: JSON.stringify(input.relAttributes),
          isDofollow: input.isDofollow,
          isLost: input.isLost,
          isBroken: input.isBroken,
          spamScore:
            input.spamScore !== null
              ? input.spamScore
              : sql`${backlinkEdges.spamScore}`,
          sourceId: input.sourceId,
          confidence: input.confidence,
          lastSeenAt: observedAt,
          updatedAt: observedAt,
        },
      })
      .returning();

    if (input.verifiedLive !== undefined) {
      await db.insert(backlinkObservations).values({
        id: `blo_${crypto.randomUUID()}`,
        edgeId: edge.id,
        organizationId: input.organizationId,
        httpStatus: input.httpStatus ?? null,
        verifiedLive: input.verifiedLive,
        sourceId: input.sourceId,
        observedAt,
        rawR2Key: input.rawR2Key ?? null,
      });
    }
    return edge;
  },

  async listEdgesForTarget(
    organizationId: string,
    targetDomain: string,
    limit = 100,
  ) {
    return db
      .select()
      .from(backlinkEdges)
      .where(
        and(
          eq(backlinkEdges.organizationId, organizationId),
          eq(backlinkEdges.targetDomain, targetDomain.trim().toLowerCase()),
        ),
      )
      .orderBy(desc(backlinkEdges.lastSeenAt))
      .limit(Math.min(Math.max(limit, 1), 500));
  },

  async listEdgesWithDomainsForTarget(
    organizationId: string,
    targetDomain: string,
    limit = 500,
  ) {
    return db
      .select({
        edge: backlinkEdges,
        domainRating: backlinkDomains.domainRating,
      })
      .from(backlinkEdges)
      .leftJoin(
        backlinkDomains,
        and(
          eq(backlinkDomains.organizationId, backlinkEdges.organizationId),
          eq(backlinkDomains.domain, backlinkEdges.sourceDomain),
        ),
      )
      .where(
        and(
          eq(backlinkEdges.organizationId, organizationId),
          eq(backlinkEdges.targetDomain, targetDomain.trim().toLowerCase()),
        ),
      )
      .orderBy(desc(backlinkEdges.lastSeenAt))
      .limit(Math.min(Math.max(limit, 1), 500));
  },

  async getGraphCounts(organizationId?: string) {
    const edgeQuery = db
      .select({ count: sql<number>`count(*)` })
      .from(backlinkEdges);
    const domainQuery = db
      .select({ count: sql<number>`count(*)` })
      .from(backlinkDomains);
    const [[edges], [domains]] = await Promise.all([
      organizationId
        ? edgeQuery.where(eq(backlinkEdges.organizationId, organizationId))
        : edgeQuery,
      organizationId
        ? domainQuery.where(eq(backlinkDomains.organizationId, organizationId))
        : domainQuery,
    ]);
    return {
      domains: Number(domains?.count ?? 0),
      edges: Number(edges?.count ?? 0),
    };
  },
};
