import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { rankObservations, serpObservations } from "@/db/schema";

interface ObservationDimensions {
  query: string;
  searchEngine?: string;
  market: string;
  language: string;
  location: string;
  device: "desktop" | "mobile";
  resultDepth: number;
  sourceId: string;
  dataKind: "observed" | "modeled";
  observedAt?: string;
}

export const SerpObservationRepository = {
  async recordSerpObservation(
    input: ObservationDimensions & {
      organizationId?: string | null;
      results: unknown[];
      datasetId?: string | null;
    },
  ) {
    const observedAt = input.observedAt ?? new Date().toISOString();
    const [row] = await db
      .insert(serpObservations)
      .values({
        id: `sobs_${crypto.randomUUID()}`,
        organizationId: input.organizationId ?? null,
        query: input.query.trim(),
        searchEngine: input.searchEngine ?? "google",
        market: input.market,
        language: input.language,
        location: input.location,
        device: input.device,
        resultDepth: input.resultDepth,
        sourceId: input.sourceId,
        dataKind: input.dataKind,
        observedAt,
        resultsJson: JSON.stringify(input.results),
        datasetId: input.datasetId ?? null,
      })
      .returning();
    return row;
  },

  async recordRankObservation(
    input: ObservationDimensions & {
      organizationId: string;
      targetDomain: string;
      rankedUrl: string | null;
      // NULL means not found within resultDepth; never coerce missing to 0 or 999.
      position: number | null;
    },
  ) {
    if (
      input.position !== null &&
      (!Number.isInteger(input.position) || input.position < 1)
    ) {
      throw new Error("Rank position must be a positive integer or null.");
    }
    const observedAt = input.observedAt ?? new Date().toISOString();
    const [row] = await db
      .insert(rankObservations)
      .values({
        id: `robs_${crypto.randomUUID()}`,
        organizationId: input.organizationId,
        query: input.query.trim(),
        targetDomain: input.targetDomain.trim().toLowerCase(),
        rankedUrl: input.rankedUrl,
        position: input.position,
        searchEngine: input.searchEngine ?? "google",
        market: input.market,
        language: input.language,
        location: input.location,
        device: input.device,
        resultDepth: input.resultDepth,
        sourceId: input.sourceId,
        dataKind: input.dataKind,
        observedAt,
      })
      .returning();
    return row;
  },

  async listRankHistory(args: {
    organizationId: string;
    targetDomain: string;
    query?: string;
    limit?: number;
  }) {
    const conditions = [
      eq(rankObservations.organizationId, args.organizationId),
      eq(
        rankObservations.targetDomain,
        args.targetDomain.trim().toLowerCase(),
      ),
    ];
    if (args.query) conditions.push(eq(rankObservations.query, args.query));
    return db
      .select()
      .from(rankObservations)
      .where(and(...conditions))
      .orderBy(desc(rankObservations.observedAt))
      .limit(Math.min(Math.max(args.limit ?? 50, 1), 200));
  },

  async getObservationCounts(organizationId?: string) {
    const serpQuery = db
      .select({ count: sql<number>`count(*)` })
      .from(serpObservations);
    const rankQuery = db
      .select({ count: sql<number>`count(*)` })
      .from(rankObservations);
    const [[serp], [rank]] = await Promise.all([
      organizationId
        ? serpQuery.where(eq(serpObservations.organizationId, organizationId))
        : serpQuery,
      organizationId
        ? rankQuery.where(eq(rankObservations.organizationId, organizationId))
        : rankQuery,
    ]);
    return {
      serpObservations: Number(serp?.count ?? 0),
      rankObservations: Number(rank?.count ?? 0),
    };
  },
};
