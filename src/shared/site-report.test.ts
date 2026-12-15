import { describe, expect, it } from "vitest";
import { buildSiteReportHtml } from "./site-report";

describe("buildSiteReportHtml", () => {
  // Anyone can search Google for markup; it must never run in a shared report.
  it("escapes search phrases that came from strangers", () => {
    const totals = { clicks: 1, impressions: 20, position: 6 };
    const query = `<img src=x onerror="alert(1)">`;
    const html = buildSiteReportHtml({
      site: "acme.ie",
      brandName: "Acme SEO",
      createdAt: new Date("2026-12-15T09:00:00Z"),
      checkup: null,
      google: {
        startDate: "2026-11-15",
        endDate: "2026-12-12",
        totals,
        previous: totals,
        topSearches: [{ query, ...totals }],
        nearTop: [{ query, page: "https://acme.ie/", ...totals }],
      },
      approved: [],
    });
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x");
  });
});
