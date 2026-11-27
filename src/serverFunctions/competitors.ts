import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getCompetitorKeywordComparison } from "@/server/features/competitors/competitorRankings";
import { resolveLabsMarket } from "@/shared/keyword-locations";
import { requireProjectContext } from "@/serverFunctions/middleware";

const competitorRankingComparisonSchema = z.object({
  projectId: z.string().uuid(),
  competitors: z.array(z.string().min(1).max(253)).max(15).default([]),
  locationCode: z.number().int().positive().optional(),
  languageCode: z.string().min(2).max(10).optional(),
  extraKeywords: z.array(z.string().min(1).max(200)).max(20).optional(),
  liveSerpKeywords: z.array(z.string().min(1).max(200)).max(3).optional(),
});

export const getCompetitorRankingComparison = createServerFn({
  method: "POST",
})
  .middleware(requireProjectContext)
  .validator(competitorRankingComparisonSchema)
  .handler(async ({ data, context }) => {
    const market = resolveLabsMarket(data, context.project);

    return getCompetitorKeywordComparison(
      {
        projectId: context.projectId,
        yourDomain: context.project.domain,
        competitors: data.competitors,
        locationCode: market.locationCode,
        languageCode: market.languageCode,
        extraKeywords: data.extraKeywords,
        liveSerpKeywords: data.liveSerpKeywords,
      },
      context,
    );
  });
