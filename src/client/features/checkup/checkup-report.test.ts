import { describe, expect, it } from "vitest";
import { buildCheckupReportHtml } from "./checkup-report";
import type { CheckupView } from "@/serverFunctions/checkup";

function checkup(overrides: Partial<CheckupView> = {}): CheckupView {
  return {
    domain: "example.com",
    running: null,
    latest: {
      auditId: "a1",
      startUrl: "https://example.com/",
      status: "completed",
      pagesCrawled: 28,
      pagesTotal: 28,
      startedAt: "2026-11-19T10:00:00.000Z",
      completedAt: "2026-11-19T10:02:00.000Z",
    },
    issues: [
      {
        issueType: "title-too-long",
        severity: "info",
        count: 1,
        samplePages: ["https://example.com/<script>"],
      },
      {
        issueType: "crawl-page-limit",
        severity: "warning",
        count: 1,
        samplePages: [],
      },
    ],
    previous: null,
    ...overrides,
  };
}

describe("check-up report", () => {
  it("returns nothing before the first check", () => {
    expect(buildCheckupReportHtml(checkup({ latest: null }))).toBeNull();
  });

  it("holds the score, the plain headline, the steps and the pages", () => {
    const html = buildCheckupReportHtml(checkup())!;
    expect(html).toContain(">99<");
    expect(html).toContain("1 page title(s) are too long");
    expect(html).toContain("How to fix it");
    expect(html).toContain("1 thing(s) to fix");
  });

  it("leaves out notes about the check itself", () => {
    expect(buildCheckupReportHtml(checkup())).not.toContain(
      "Only part of your site was checked",
    );
  });

  it("escapes page addresses so the report can't run code", () => {
    const html = buildCheckupReportHtml(checkup())!;
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});
