import { describe, expect, it } from "vitest";
import {
  countChange,
  googleHeadline,
  plainPosition,
  positionChange,
  quickWins,
  shortPage,
} from "./google-results";

describe("countChange", () => {
  it("reports percentages on a meaningful base", () => {
    expect(countChange(2653, 1112)).toEqual({ tone: "up", text: "up 139%" });
    expect(countChange(50, 100)).toEqual({ tone: "down", text: "down 50%" });
    expect(countChange(102, 100)).toEqual({
      tone: "same",
      text: "about the same",
    });
  });

  it("uses plain counts on a tiny base instead of noisy percentages", () => {
    expect(countChange(9, 16)).toEqual({ tone: "down", text: "down 44%" });
    expect(countChange(3, 1)).toEqual({ tone: "up", text: "up from 1" });
    expect(countChange(4, 4)).toEqual({ tone: "same", text: "no change" });
  });

  it("handles an empty previous period", () => {
    expect(countChange(5, 0)).toEqual({ tone: "up", text: "new this month" });
    expect(countChange(0, 0)).toEqual({ tone: "same", text: "no change" });
  });
});

describe("positionChange", () => {
  it("treats a lower position as better", () => {
    expect(positionChange(12, 20)).toEqual({ tone: "up", text: "up 8 places" });
    expect(positionChange(61.1, 47.5)).toEqual({
      tone: "down",
      text: "down 14 places",
    });
    expect(positionChange(10.2, 10.6)).toEqual({
      tone: "same",
      text: "about the same",
    });
    expect(positionChange(0, 10)).toEqual({ tone: "same", text: "no change" });
  });
});

describe("plainPosition", () => {
  it("names the Google page", () => {
    expect(plainPosition(2)).toBe("at the top of Google");
    expect(plainPosition(6.7)).toBe("on Google's first page");
    expect(plainPosition(15.8)).toBe("on Google's second page");
    expect(plainPosition(61.1)).toBe("on page 7 of Google");
    expect(plainPosition(0)).toBe("not on Google yet");
  });
});

describe("googleHeadline", () => {
  it("summarises the month", () => {
    expect(
      googleHeadline(
        { clicks: 9, impressions: 2653, position: 61 },
        { clicks: 16, impressions: 1112, position: 47 },
      ),
    ).toBe(
      "Google showed your site 2,653 times and 9 people clicked through. You're showing up more often, but fewer people click. The quick wins below help with that.",
    );
    expect(
      googleHeadline(
        { clicks: 0, impressions: 0, position: 0 },
        { clicks: 0, impressions: 0, position: 0 },
      ),
    ).toMatch(/hasn't shown/);
    expect(
      googleHeadline(
        { clicks: 30, impressions: 300, position: 9 },
        { clicks: 10, impressions: 100, position: 12 },
      ),
    ).toMatch(/getting seen more often.$/);
  });
});

describe("quickWins", () => {
  it("keeps one row per search, most-seen first, capped", () => {
    const wins = quickWins(
      [
        {
          query: "a",
          page: "https://x.com/1",
          clicks: 0,
          impressions: 3,
          position: 9,
        },
        {
          query: "b",
          page: "https://x.com/2",
          clicks: 0,
          impressions: 12,
          position: 15.8,
        },
        {
          query: "a",
          page: "https://x.com/3",
          clicks: 0,
          impressions: 7,
          position: 6.4,
        },
        {
          query: " ",
          page: "https://x.com/4",
          clicks: 0,
          impressions: 99,
          position: 6,
        },
      ],
      5,
    );
    expect(wins.map((w) => [w.query, w.page, w.position, w.where])).toEqual([
      ["b", "https://x.com/2", 16, "on Google's second page"],
      ["a", "https://x.com/3", 6, "on Google's first page"],
    ]);
    expect(
      quickWins(
        Array.from({ length: 9 }, (_, i) => ({
          query: `q${i}`,
          page: "https://x.com/",
          clicks: 0,
          impressions: i,
          position: 8,
        })),
      ),
    ).toHaveLength(5);
  });
});

describe("shortPage", () => {
  it("shortens URLs", () => {
    expect(shortPage("https://text-humanize.com/")).toBe("your home page");
    expect(shortPage("https://text-humanize.com/blog/x")).toBe("/blog/x");
    expect(shortPage("not a url")).toBe("not a url");
  });
});
