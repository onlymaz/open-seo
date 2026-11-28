import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockDataforseoClient = {
  keywords: {
    ideas: vi.fn(),
    suggestions: vi.fn(),
    related: vi.fn(),
    adsIdeas: vi.fn(),
  },
};

vi.mock("@/server/lib/dataforseo", () => ({
  createDataforseoClient: vi.fn(() => mockDataforseoClient),
}));

import type { AdsKeywordIdeaItem } from "@/server/lib/dataforseo";
import { AppError } from "@/server/lib/errors";
import {
  detectAutocompleteIntent,
  fetchGoogleAdsResearchRows,
  fetchGoogleAutocompleteKeywords,
  fetchResearchRowsBySource,
  isDataforseoCredentialsError,
  mapAdsKeywordItems,
} from "./research-data";

const mockCustomer = {
  organizationId: "org_test",
  userId: "user_test",
  userEmail: "test@example.com",
};

describe("mapAdsKeywordItems", () => {
  it("dedupes case-variant keywords and skips empty ones", () => {
    const items: AdsKeywordIdeaItem[] = [
      { keyword: "northern lights tour", search_volume: 320 },
      { keyword: "Northern Lights Tour", search_volume: 320 },
      { keyword: undefined },
    ];
    const rows = mapAdsKeywordItems(items);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      keyword: "northern lights tour",
      searchVolume: 320,
      competition: null,
      cpc: null,
      trend: [],
    });
  });
});

describe("detectAutocompleteIntent", () => {
  it("classifies transactional keywords correctly", () => {
    expect(detectAutocompleteIntent("free seo tool")).toBe("transactional");
    expect(detectAutocompleteIntent("ai detector app")).toBe("transactional");
    expect(detectAutocompleteIntent("download video editor")).toBe(
      "transactional",
    );
    expect(detectAutocompleteIntent("text humanizer online")).toBe(
      "transactional",
    );
    expect(detectAutocompleteIntent("meta description generator")).toBe(
      "transactional",
    );
    expect(detectAutocompleteIntent("image to pdf converter")).toBe(
      "transactional",
    );
  });

  it("classifies informational keywords correctly", () => {
    expect(detectAutocompleteIntent("how to improve ctr")).toBe(
      "informational",
    );
    expect(detectAutocompleteIntent("what is canonical tag")).toBe(
      "informational",
    );
    expect(detectAutocompleteIntent("seo audit guide for beginners")).toBe(
      "informational",
    );
    expect(detectAutocompleteIntent("nextjs routing tutorial")).toBe(
      "informational",
    );
    expect(detectAutocompleteIntent("why technical seo matters")).toBe(
      "informational",
    );
  });

  it("classifies commercial keywords correctly", () => {
    expect(detectAutocompleteIntent("best rank tracking software")).toBe(
      "commercial",
    );
    expect(detectAutocompleteIntent("screaming frog review")).toBe(
      "commercial",
    );
    expect(detectAutocompleteIntent("semrush vs ahrefs")).toBe("commercial");
    expect(detectAutocompleteIntent("compare backlink checkers")).toBe(
      "commercial",
    );
    expect(detectAutocompleteIntent("surfer seo alternative")).toBe(
      "commercial",
    );
  });

  it("classifies unclassified keywords as unknown", () => {
    expect(detectAutocompleteIntent("search engine optimization")).toBe(
      "unknown",
    );
    expect(detectAutocompleteIntent("website audit")).toBe("unknown");
  });
});

describe("fetchGoogleAutocompleteKeywords", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      const urlStr = String(url);
      if (urlStr.includes("free")) {
        return {
          ok: true,
          json: async () => [
            "seo free",
            [
              "free seo audit",
              "free seo tool online",
              "seo tool free download",
            ],
          ],
        };
      }
      if (urlStr.includes("best")) {
        return {
          ok: true,
          json: async () => [
            "seo best",
            ["best seo software", "best seo tools 2026", "best seo guide"],
          ],
        };
      }
      if (urlStr.includes("vs")) {
        return {
          ok: true,
          json: async () => ["seo vs", ["seo vs sem", "seo vs ppc compare"]],
        };
      }
      return {
        ok: true,
        json: async () => [
          "seo",
          ["seo analysis", "how to learn seo", "seo checker online"],
        ],
      };
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("harvests unique keyword suggestions with null metrics and inferred intents", async () => {
    const rows = await fetchGoogleAutocompleteKeywords("seo", 30);

    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(30);

    // Verify row structure
    for (const row of rows) {
      expect(typeof row.keyword).toBe("string");
      expect(row.keyword).toBe(row.keyword.toLowerCase().trim());
      expect(row.searchVolume).toBeNull();
      expect(row.trend).toEqual([]);
      expect(row.keywordDifficulty).toBeNull();
      expect(row.cpc).toBeNull();
      expect(row.competition).toBeNull();
      expect([
        "transactional",
        "informational",
        "commercial",
        "unknown",
      ]).toContain(row.intent);
    }

    // Spot-check intent detection on returned rows
    const freeRow = rows.find((r) => r.keyword.includes("free"));
    expect(freeRow?.intent).toBe("transactional");

    const howToRow = rows.find((r) => r.keyword.includes("how to"));
    expect(howToRow?.intent).toBe("informational");

    const bestRow = rows.find((r) => r.keyword.includes("best"));
    expect(bestRow?.intent).toBe("commercial");
  });

  it("returns fallback with seed keyword if autocomplete API returns empty", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      json: async () => [],
    });

    const rows = await fetchGoogleAutocompleteKeywords("niche keyword", 10);
    expect(rows).toHaveLength(1);
    expect(rows[0].keyword).toBe("niche keyword");
    expect(rows[0].searchVolume).toBeNull();
    expect(rows[0].intent).toBe("unknown");
  });
});

describe("isDataforseoCredentialsError", () => {
  it("identifies AppError auth failures", () => {
    expect(
      isDataforseoCredentialsError(
        new AppError("DATAFORSEO_AUTH_FAILED", "Auth failed"),
      ),
    ).toBe(true);
    expect(
      isDataforseoCredentialsError(
        new AppError("AUTH_CONFIG_MISSING", "Config missing"),
      ),
    ).toBe(true);
    expect(
      isDataforseoCredentialsError(
        new AppError("UNAUTHENTICATED", "Unauthenticated"),
      ),
    ).toBe(true);
    expect(
      isDataforseoCredentialsError(new AppError("NOT_FOUND", "Not found")),
    ).toBe(false);
  });

  it("identifies standard errors with credential/auth keywords", () => {
    expect(
      isDataforseoCredentialsError(new Error("Missing DATAFORSEO_API_KEY")),
    ).toBe(true);
    expect(
      isDataforseoCredentialsError(new Error("Integration not configured")),
    ).toBe(true);
    expect(isDataforseoCredentialsError(new Error("DataForSEO HTTP 401"))).toBe(
      true,
    );
    expect(
      isDataforseoCredentialsError(new Error("Network connection reset")),
    ).toBe(false);
  });
});

describe("fetchResearchRowsBySource fallback behavior", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        "content marketing",
        [
          "content marketing strategy guide",
          "best content marketing tools",
          "free content marketing course online",
        ],
      ],
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.clearAllMocks();
  });

  it("falls back to Google Autocomplete when DataForSEO throws an auth failure", async () => {
    mockDataforseoClient.keywords.ideas.mockRejectedValue(
      new AppError(
        "DATAFORSEO_AUTH_FAILED",
        "DataForSEO authentication failed",
      ),
    );

    const rows = await fetchResearchRowsBySource(
      {
        seedKeyword: "content marketing",
        locationCode: 2840,
        languageCode: "en",
        resultLimit: 20,
        source: "ideas",
      },
      mockCustomer,
    );

    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].keyword).toContain("content marketing");
    expect(rows[0].searchVolume).toBeNull();
  });

  it("falls back to Google Autocomplete in fetchGoogleAdsResearchRows on auth failure", async () => {
    mockDataforseoClient.keywords.adsIdeas.mockRejectedValue(
      new Error(
        "DataForSEO HTTP 401 on /v3/keywords_data/google_ads/keywords_for_keywords/live",
      ),
    );

    const rows = await fetchGoogleAdsResearchRows(
      {
        seedKeyword: "content marketing",
        locationCode: 2840,
        languageCode: "en",
        resultLimit: 20,
      },
      mockCustomer,
    );

    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].keyword).toContain("content marketing");
    expect(rows[0].searchVolume).toBeNull();
  });
});
