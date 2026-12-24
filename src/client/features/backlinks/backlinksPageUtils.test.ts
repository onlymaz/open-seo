import { describe, expect, it } from "vitest";
import {
  buildSummaryStats,
  formatCompactDate,
  formatMonthLabel,
  truncateMiddle,
} from "./backlinksPageUtils";

describe("buildSummaryStats", () => {
  it("tells a figure nobody measured apart from a measured zero", () => {
    const stats = buildSummaryStats({
      target: "example.com",
      displayTarget: "example.com",
      scope: "domain",
      summary: {
        rank: null,
        backlinks: null,
        referringPages: null,
        referringDomains: null,
        brokenBacklinks: 0,
        brokenPages: null,
        backlinksSpamScore: null,
        targetSpamScore: null,
        newBacklinks: null,
        lostBacklinks: null,
        newReferringDomains: null,
        lostReferringDomains: null,
      },
      trends: [],
      newLostTrends: [],
      fetchedAt: "2026-12-24T00:00:00.000Z",
    });
    const value = (label: string) =>
      stats.find((stat) => stat.label === label)?.value;
    expect(value("Backlinks")).toBe("Not measured");
    expect(value("Backlink Spam Score")).toBe("Not measured");
    expect(value("Broken Backlinks")).toBe("0");
  });
});

describe("truncateMiddle", () => {
  it("never returns a string longer than maxLength", () => {
    const value = "/very/long/path/segment/that/keeps/going/here";
    for (let maxLength = 0; maxLength <= value.length; maxLength++) {
      expect(truncateMiddle(value, maxLength).length).toBeLessThanOrEqual(
        maxLength,
      );
    }
  });

  it("keeps head and tail around a middle ellipsis", () => {
    expect(truncateMiddle("abcdefghijklmno", 10)).toBe("abc...mno");
    expect(truncateMiddle("/very/long/path/segment/here", 12)).toBe(
      "/ver...here",
    );
  });
});

describe("formatCompactDate", () => {
  // `new Date("2026-03-01")` is UTC midnight, which renders as Feb 28 anywhere
  // west of UTC. Comparing against local midnight fails there.
  it("shows the calendar date it was given", () => {
    expect(formatCompactDate("2026-03-01")).toBe(
      new Date(2026, 2, 1).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      }),
    );
  });
});

describe("formatMonthLabel", () => {
  it("labels the month it was given", () => {
    expect(formatMonthLabel("2026-03-01")).toBe(
      new Date(2026, 2, 1).toLocaleDateString(undefined, {
        month: "short",
        year: "2-digit",
      }),
    );
  });
});
