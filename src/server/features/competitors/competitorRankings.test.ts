import { describe, expect, it } from "vitest";
import { AppError } from "@/server/lib/errors";
import {
  domainMatchesHostname,
  isProviderBillingOrUnavailableError,
  mergeCompetitorKeywordRankings,
} from "./competitorRankingMerge";

describe("competitorRankings", () => {
  it("matches exact hostnames and subdomains regardless of www or protocol", () => {
    expect(domainMatchesHostname("https://www.Ahrefs.com/blog", "ahrefs.com")).toBe(
      true,
    );
    expect(domainMatchesHostname("app.ahrefs.com", "ahrefs.com")).toBe(true);
    expect(domainMatchesHostname("fakeahrefs.com", "ahrefs.com")).toBe(false);
  });

  it("classifies winning, losing, tied, gap, and tracked_only statuses accurately", () => {
    const rows = mergeCompetitorKeywordRankings({
      yourDomain: "text-humanize.com",
      competitors: ["undetectable.ai", "quillbot.com"],
      rankTrackingRows: [
        {
          keyword: "ai humanizer",
          searchVolume: 90500,
          keywordDifficulty: 64,
          position: 4,
          url: "https://text-humanize.com/",
        },
        {
          keyword: "bypass turnitin",
          searchVolume: 40500,
          keywordDifficulty: 58,
          position: 2,
          url: "https://text-humanize.com/bypass-turnitin",
        },
        {
          keyword: "unranked tracked keyword",
          searchVolume: 500,
          keywordDifficulty: 20,
          position: null,
          url: null,
        },
      ],
      domainKeywordsByHost: [
        {
          host: "undetectable.ai",
          items: [
            {
              keyword: "ai humanizer",
              position: 1,
              searchVolume: 90500,
              traffic: 32000,
              url: "https://undetectable.ai/",
              keywordDifficulty: 64,
            },
            {
              keyword: "ai detector bypass",
              position: 2,
              searchVolume: 22000,
              traffic: 8400,
              url: "https://undetectable.ai/detector",
              keywordDifficulty: 51,
            },
          ],
        },
        {
          host: "quillbot.com",
          items: [
            {
              keyword: "bypass turnitin",
              position: 7,
              searchVolume: 40500,
              traffic: 4100,
              url: "https://quillbot.com/paraphraser",
              keywordDifficulty: 58,
            },
          ],
        },
      ],
    });

    const byKeyword = Object.fromEntries(rows.map((r) => [r.keyword, r]));

    expect(byKeyword["ai humanizer"]?.status).toBe("losing");
    expect(byKeyword["ai humanizer"]?.positionDelta).toBe(-3);
    expect(byKeyword["ai humanizer"]?.bestCompetitor).toEqual({
      domain: "undetectable.ai",
      position: 1,
      url: "https://undetectable.ai/",
      source: "domain_keywords",
    });

    expect(byKeyword["bypass turnitin"]?.status).toBe("winning");
    expect(byKeyword["bypass turnitin"]?.positionDelta).toBe(5);

    expect(byKeyword["ai detector bypass"]?.status).toBe("gap");
    expect(byKeyword["ai detector bypass"]?.yourRank).toBeNull();
    expect(byKeyword["ai detector bypass"]?.bestCompetitor?.position).toBe(2);

    expect(byKeyword["unranked tracked keyword"]?.status).toBe(
      "tracked_only",
    );
  });

  it("prefers SERP positions and merges GSC clicks cleanly", () => {
    const rows = mergeCompetitorKeywordRankings({
      yourDomain: "text-humanize.com",
      competitors: ["undetectable.ai"],
      gscRows: [
        {
          keyword: "text humanize",
          position: 3.4,
          clicks: 120,
          impressions: 1400,
        },
      ],
      serpResults: [
        {
          keyword: "text humanize",
          items: [
            {
              rank: 1,
              domain: "text-humanize.com",
              url: "https://text-humanize.com/",
              title: "Text Humanize",
            },
            {
              rank: 4,
              domain: "undetectable.ai",
              url: "https://undetectable.ai/",
              title: "Undetectable AI",
            },
          ],
        },
      ],
    });

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      keyword: "text humanize",
      status: "winning",
      positionDelta: 3,
      yourRank: {
        position: 1,
        source: "serp",
        clicks: 120,
        impressions: 1400,
      },
      bestCompetitor: {
        domain: "undetectable.ai",
        position: 4,
        source: "serp",
      },
    });
  });

  it("identifies billing and upstream DataForSEO errors for graceful fallback", () => {
    expect(
      isProviderBillingOrUnavailableError(
        new AppError("PAYMENT_REQUIRED", "Need credits"),
      ),
    ).toEqual({ billingIssue: true, unavailable: true });

    expect(
      isProviderBillingOrUnavailableError(
        new Error("DataForSEO returned HTTP 402 Payment Required"),
      ),
    ).toEqual({ billingIssue: true, unavailable: true });

    expect(
      isProviderBillingOrUnavailableError(new AppError("UPSTREAM_UNAVAILABLE")),
    ).toEqual({ billingIssue: false, unavailable: true });
  });
});
