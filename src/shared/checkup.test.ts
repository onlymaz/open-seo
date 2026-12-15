import { sort } from "remeda";
import { describe, expect, it } from "vitest";
import { AUDIT_ISSUE_TYPES } from "./audit-issues";
import {
  PLAIN_ISSUES,
  checkupScore,
  compareChecks,
  isCheckNote,
  scoreVerdict,
  sortForAction,
} from "./checkup";
import { plainHeadline } from "./checkup-headline";

const byName = (a: string, b: string) => a.localeCompare(b);

describe("check-up plain-language copy", () => {
  it("covers every issue type the audit engine can raise", () => {
    expect(sort(Object.keys(PLAIN_ISSUES), byName)).toEqual(
      sort(Object.keys(AUDIT_ISSUE_TYPES), byName),
    );
  });

  it("gives every issue a headline, a reason and at least one step", () => {
    for (const [type, plain] of Object.entries(PLAIN_ISSUES)) {
      expect(plain.headline, type).not.toBe("");
      expect(plain.why, type).not.toBe("");
      expect(plain.steps.length, type).toBeGreaterThan(0);
    }
  });

  it("fills in the page count", () => {
    expect(plainHeadline("missing-title", 3)).toBe("3 pages have no title");
    expect(plainHeadline("missing-title", 1)).toBe("1 page has no title");
  });
});

describe("check-up score", () => {
  it("is 100 for a clean site", () => {
    expect(checkupScore([], 28)).toBe(100);
  });

  it("matches the real text-humanize.com audit: 6 long descriptions + 1 long title out of 28 pages", () => {
    // 2 × (0.5 + 0.5 × 6/28) + 2 × (0.5 + 0.5 × 1/28) = 2.25 → 98
    expect(
      checkupScore(
        [
          {
            issueType: "meta-description-too-long",
            severity: "info",
            count: 6,
          },
          { issueType: "title-too-long", severity: "info", count: 1 },
        ],
        28,
      ),
    ).toBe(98);
  });

  it("weighs critical problems far more than notes", () => {
    const critical = checkupScore(
      [{ issueType: "server-error", severity: "critical", count: 28 }],
      28,
    );
    expect(critical).toBe(85);
  });

  it("ignores notes about the check itself", () => {
    expect(
      checkupScore(
        [{ issueType: "crawl-page-limit", severity: "warning", count: 1 }],
        50,
      ),
    ).toBe(100);
    expect(isCheckNote("crawl-page-limit")).toBe(true);
  });

  it("never goes below 0", () => {
    const groups = Object.keys(AUDIT_ISSUE_TYPES).map((issueType) => ({
      issueType,
      severity: "critical" as const,
      count: 100,
    }));
    expect(checkupScore(groups, 10)).toBe(0);
  });

  it("labels the score in plain words", () => {
    expect(scoreVerdict(98).label).toBe("Your site is in good shape");
    expect(scoreVerdict(40).tone).toBe("danger");
  });
});

describe("check-up ordering and progress", () => {
  it("lists critical problems first, then by pages affected", () => {
    const sorted = sortForAction([
      { issueType: "a", severity: "info", count: 50 },
      { issueType: "b", severity: "critical", count: 1 },
      { issueType: "c", severity: "warning", count: 2 },
      { issueType: "d", severity: "warning", count: 9 },
    ]);
    expect(sorted.map((g) => g.issueType)).toEqual(["b", "d", "c", "a"]);
  });

  it("reports what was fixed, improved, got worse or is new", () => {
    const progress = compareChecks(
      [
        { issueType: "title-too-long", severity: "info", count: 1 },
        { issueType: "meta-description-too-long", severity: "info", count: 6 },
        { issueType: "slow-response", severity: "info", count: 2 },
      ],
      [
        { issueType: "meta-description-too-long", severity: "info", count: 4 },
        { issueType: "slow-response", severity: "info", count: 3 },
        { issueType: "missing-h1", severity: "warning", count: 1 },
        { issueType: "crawl-page-limit", severity: "warning", count: 1 },
      ],
    );
    expect(progress).toEqual({
      fixed: ["title-too-long"],
      improved: ["meta-description-too-long"],
      worse: ["slow-response"],
      added: ["missing-h1"],
    });
  });
});
