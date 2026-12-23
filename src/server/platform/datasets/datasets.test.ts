import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type * as BacklinkGraphModule from "./BacklinkGraphRepository";
import type * as SerpObsModule from "./SerpObservationRepository";
import {
  normalizeGoogleAdsHistoricalMetrics,
  normalizeGoogleAdsKeywordIdeas,
} from "@/server/platform/providers/google-ads-direct";
import {
  AI_SCORING_VERSION,
  evaluateAiVisibilityResponse,
} from "@/server/platform/providers/ai-prompt-contract";

vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));

let client: Client;
let BacklinkGraphRepository: typeof BacklinkGraphModule.BacklinkGraphRepository;
let SerpObservationRepository: typeof SerpObsModule.SerpObservationRepository;

beforeAll(async () => {
  client = createClient({ url: "file::memory:" });
  const testDb = drizzle(client);
  vi.doMock("@/db", () => ({ db: testDb }));
  vi.doMock("@/db/d1/client", () => ({ d1Db: testDb }));
  vi.doMock("@/db/pg/client", () => ({ pgDb: null }));

  await client.executeMultiple(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE organization (id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE backlink_domains (
      id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
      domain TEXT NOT NULL, source_id TEXT NOT NULL, domain_rating INTEGER,
      confidence TEXT NOT NULL DEFAULT 'low', first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX backlink_domains_org_domain_uidx ON backlink_domains(organization_id, domain);
    CREATE TABLE backlink_edges (
      id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
      target_domain TEXT NOT NULL, source_domain TEXT NOT NULL, source_url TEXT NOT NULL, target_url TEXT NOT NULL,
      anchor TEXT, rel_attributes_json TEXT NOT NULL DEFAULT '[]', is_dofollow INTEGER,
      is_lost INTEGER NOT NULL DEFAULT 0, is_broken INTEGER NOT NULL DEFAULT 0, spam_score INTEGER,
      source_id TEXT NOT NULL, confidence TEXT NOT NULL DEFAULT 'low',
      first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX backlink_edges_org_edge_uidx ON backlink_edges(organization_id, target_domain, source_url, target_url);
    CREATE TABLE backlink_observations (
      id TEXT PRIMARY KEY, edge_id TEXT NOT NULL REFERENCES backlink_edges(id) ON DELETE CASCADE,
      organization_id TEXT NOT NULL, http_status INTEGER, verified_live INTEGER NOT NULL,
      source_id TEXT NOT NULL, observed_at TEXT NOT NULL, raw_r2_key TEXT
    );
    CREATE TABLE serp_observations (
      id TEXT PRIMARY KEY, organization_id TEXT, query TEXT NOT NULL, search_engine TEXT NOT NULL DEFAULT 'google',
      market TEXT NOT NULL, language TEXT NOT NULL, location TEXT NOT NULL, device TEXT NOT NULL,
      result_depth INTEGER NOT NULL DEFAULT 10, source_id TEXT NOT NULL, data_kind TEXT NOT NULL DEFAULT 'observed',
      observed_at TEXT NOT NULL, results_json TEXT NOT NULL DEFAULT '[]', dataset_id TEXT
    );
    CREATE TABLE rank_observations (
      id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
      query TEXT NOT NULL, target_domain TEXT NOT NULL, ranked_url TEXT, position INTEGER,
      search_engine TEXT NOT NULL DEFAULT 'google', market TEXT NOT NULL, language TEXT NOT NULL,
      location TEXT NOT NULL, device TEXT NOT NULL, result_depth INTEGER NOT NULL DEFAULT 10,
      source_id TEXT NOT NULL, data_kind TEXT NOT NULL DEFAULT 'observed', observed_at TEXT NOT NULL
    );
  `);

  ({ BacklinkGraphRepository } = await import("./BacklinkGraphRepository"));
  ({ SerpObservationRepository } = await import("./SerpObservationRepository"));
});

afterAll(() => client.close());

beforeEach(async () => {
  await client.executeMultiple(`
    DELETE FROM rank_observations;
    DELETE FROM serp_observations;
    DELETE FROM backlink_observations;
    DELETE FROM backlink_edges;
    DELETE FROM backlink_domains;
    DELETE FROM organization;
    INSERT INTO organization (id, name, slug, created_at) VALUES ('org-a', 'Org A', 'org-a', 1);
    INSERT INTO organization (id, name, slug, created_at) VALUES ('org-b', 'Org B', 'org-b', 1);
  `);
});

describe("Phase 5 independent datasets & provenance contracts", () => {
  it("upserts relational backlink graph edges without coercing nulls or crossing tenants", async () => {
    await BacklinkGraphRepository.upsertEdgeAndObservation({
      organizationId: "org-a",
      targetDomain: "acme.com",
      sourceDomain: "news.example.org",
      sourceUrl: "https://news.example.org/story",
      targetUrl: "https://acme.com/",
      anchor: "Acme",
      relAttributes: [],
      isDofollow: null,
      isLost: false,
      isBroken: false,
      spamScore: null,
      domainRating: 55,
      sourceId: "first-party/http-link-verifier",
      confidence: "high",
      httpStatus: 200,
      verifiedLive: true,
    });
    // Second observation with unknown DR (null) MUST NOT overwrite known 55.
    await BacklinkGraphRepository.upsertEdgeAndObservation({
      organizationId: "org-a",
      targetDomain: "acme.com",
      sourceDomain: "news.example.org",
      sourceUrl: "https://news.example.org/story",
      targetUrl: "https://acme.com/",
      anchor: "Acme Updated",
      relAttributes: ["nofollow"],
      isDofollow: false,
      isLost: false,
      isBroken: false,
      spamScore: null,
      domainRating: null,
      sourceId: "customer-import/csv",
      confidence: "medium",
      httpStatus: 200,
      verifiedLive: true,
    });

    const edgesA = await BacklinkGraphRepository.listEdgesForTarget(
      "org-a",
      "acme.com",
    );
    expect(edgesA).toHaveLength(1);
    expect(edgesA[0]?.isDofollow).toBe(false);
    expect(edgesA[0]?.spamScore).toBeNull();
    expect(
      await BacklinkGraphRepository.listEdgesForTarget("org-b", "acme.com"),
    ).toHaveLength(0);

    const domRows = await client.execute(
      "SELECT domain_rating FROM backlink_domains WHERE domain = 'news.example.org'",
    );
    expect(domRows.rows[0]?.domain_rating).toBe(55);
  });

  it("records SERP and rank observations with explicit dimensions and null for not-found", async () => {
    await SerpObservationRepository.recordSerpObservation({
      organizationId: "org-a",
      query: "technical seo audit",
      market: "US",
      language: "en",
      location: "United States",
      device: "desktop",
      resultDepth: 10,
      sourceId: "first-party/serp-observer",
      dataKind: "observed",
      results: [{ position: 1, url: "https://example.org/guide" }],
    });
    await SerpObservationRepository.recordRankObservation({
      organizationId: "org-a",
      query: "technical seo audit",
      targetDomain: "acme.com",
      rankedUrl: null,
      position: null,
      market: "US",
      language: "en",
      location: "United States",
      device: "desktop",
      resultDepth: 10,
      sourceId: "first-party/serp-observer",
      dataKind: "observed",
    });
    await expect(
      SerpObservationRepository.recordRankObservation({
        organizationId: "org-a",
        query: "bad",
        targetDomain: "acme.com",
        rankedUrl: null,
        position: 0,
        market: "US",
        language: "en",
        location: "United States",
        device: "desktop",
        resultDepth: 10,
        sourceId: "first-party/serp-observer",
        dataKind: "observed",
      }),
    ).rejects.toThrow(/positive integer or null/);

    const hist = await SerpObservationRepository.listRankHistory({
      organizationId: "org-a",
      targetDomain: "acme.com",
    });
    expect(hist).toHaveLength(1);
    expect(hist[0]?.position).toBeNull();
    expect(hist[0]?.dataKind).toBe("observed");
  });

  it("normalizes Google Ads API metrics strictly preserving null vs real 0", () => {
    const historical = normalizeGoogleAdsHistoricalMetrics({
      results: [
        {
          text: "zero volume term",
          keywordMetrics: {
            avgMonthlySearches: "0",
            competition: "LOW",
            competitionIndex: "0",
            lowTopOfPageBidMicros: "0",
            highTopOfPageBidMicros: "1500000",
          },
        },
        {
          text: "missing metrics term",
          keywordMetrics: {
            competition: "UNSPECIFIED",
          },
        },
      ],
    });
    expect(historical[0]?.searchVolume).toBe(0);
    expect(historical[0]?.competitionRatio).toBe(0);
    expect(historical[0]?.lowBidUsd).toBe(0);
    expect(historical[0]?.highBidUsd).toBe(1.5);
    expect(historical[1]?.searchVolume).toBeNull();
    expect(historical[1]?.competitionLevel).toBeNull();
    expect(historical[1]?.competitionRatio).toBeNull();
    expect(historical[1]?.lowBidUsd).toBeNull();

    const ideas = normalizeGoogleAdsKeywordIdeas({
      results: [{ text: "seo checker" }],
    });
    expect(ideas[0]?.searchVolume).toBeNull();
    expect(ideas[0]?.sourceId).toBe("official/google-ads-direct");
  });

  it("evaluates AI visibility responses deterministically with explicit scoring version", () => {
    const evaluated = evaluateAiVisibilityResponse({
      modelId: "gpt-4o",
      answerText: "Acme SEO is a great crawler alongside ExampleTools.",
      citedUrls: ["https://www.acme.com/blog/audit", "https://other.org"],
      targetBrands: ["Acme SEO", "MissingBrand"],
      targetDomain: "acme.com",
    });
    expect(evaluated.scoringVersion).toBe(AI_SCORING_VERSION);
    expect(evaluated.brandMentioned).toBe(true);
    expect(evaluated.domainCited).toBe(true);
    expect(evaluated.brandShareScore).toBe(0.5);
    expect(evaluated.dataKind).toBe("observed");
  });
});
