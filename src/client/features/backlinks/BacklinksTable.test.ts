import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { expect, it, vi } from "vitest";
import { mapBacklinksRows } from "@/server/features/backlinks/services/backlinksRowMappers";
import { BacklinksTable } from "./BacklinksTable";
import { ReferringDomainsTable } from "./ReferringDomainsTable";

it("distinguishes zero from missing spam scores without changing boundary values", () => {
  const rows = mapBacklinksRows(
    [undefined, null, 0, 39, 40].map((score) => ({
      url_from: "https://openseo.so/",
      backlink_spam_score: score,
    })),
  );
  const html = renderToStaticMarkup(
    createElement(BacklinksTable, {
      rows,
      domainRatings: null,
      sorting: [],
      onSortingChange: vi.fn(),
      expansion: null,
    }),
  );
  const $ = load(html);
  const scores = $("tbody tr")
    .map((_, row) => $(row).find("td").eq(6).text())
    .get();
  expect(scores).toEqual(["-", "-", "0", "39", "40"]);
  expect($("[title='Spam score unknown']")).toHaveLength(2);
});

it("renders WebGraph and Live verified provenance badges without shifting columns", () => {
  const rows = [
    {
      domainFrom: "graph.example",
      urlFrom: "https://graph.example/",
      urlTo: "https://text-humanize.com/",
      anchor: null,
      itemType: "webgraph",
      isDofollow: null,
      relAttributes: [],
      rank: 64,
      domainFromRank: 64,
      pageFromRank: null,
      spamScore: null,
      firstSeen: "2026-12-01",
      lastSeen: "2026-12-10",
      isLost: false,
      isBroken: false,
      linksCount: 1,
      sourceId: "common-crawl/webgraph",
      confidence: "medium" as const,
    },
    {
      domainFrom: "verified.example",
      urlFrom: "https://verified.example/post",
      urlTo: "https://text-humanize.com/guide",
      anchor: "Humanizer Guide",
      itemType: "anchor",
      isDofollow: true,
      relAttributes: [],
      rank: 50,
      domainFromRank: 50,
      pageFromRank: null,
      spamScore: null,
      firstSeen: "2026-12-05",
      lastSeen: "2026-12-10",
      isLost: false,
      isBroken: false,
      linksCount: 1,
      sourceId: "first-party/http-link-verifier",
      confidence: "high" as const,
    },
  ];
  const html = renderToStaticMarkup(
    createElement(BacklinksTable, {
      rows,
      domainRatings: null,
      sorting: [],
      onSortingChange: vi.fn(),
      expansion: null,
    }),
  );
  const $ = load(html);
  expect(html).toContain("WebGraph");
  expect(html).toContain("Live verified");
  const scores = $("tbody tr")
    .map((_, row) => $(row).find("td").eq(6).text())
    .get();
  expect(scores).toEqual(["-", "-"]);

  const domainHtml = renderToStaticMarkup(
    createElement(ReferringDomainsTable, {
      rows: [
        {
          domain: "graph.example",
          backlinks: 1,
          referringPages: 1,
          rank: 64,
          spamScore: null,
          firstSeen: "2026-12-01",
          brokenBacklinks: 0,
          brokenPages: 0,
          sourceId: "common-crawl/webgraph",
          confidence: "medium",
        },
      ],
      domainRatings: null,
      sorting: [],
      onSortingChange: vi.fn(),
    }),
  );
  expect(domainHtml).toContain("WebGraph");
});
