import { sort } from "remeda";

/**
 * Plain-language wording for the Google results on the Website check-up page.
 * Pure helpers so the wording rules are unit tested without a GSC client.
 */

type Totals = { clicks: number; impressions: number; position: number };

type QuickWinRow = {
  query: string;
  page: string;
  clicks: number;
  impressions: number;
  position: number;
};

export type ChangeTone = "up" | "down" | "same";

export type PlainChange = { tone: ChangeTone; text: string };

type QuickWin = {
  query: string;
  page: string;
  impressions: number;
  /** Rounded position, 1 = top result. */
  position: number;
  where: string;
};

const QUICK_WIN_LIMIT = 5;
// Below this many impressions a percentage swing is noise ("1 → 2 = +100%").
const MIN_BASE_FOR_PERCENT = 10;

/** "up 25%" / "down 40%" / "about the same" for a count where more is better. */
export function countChange(current: number, previous: number): PlainChange {
  if (previous <= 0) {
    return current > 0
      ? { tone: "up", text: "new this month" }
      : { tone: "same", text: "no change" };
  }
  if (previous < MIN_BASE_FOR_PERCENT) {
    const diff = current - previous;
    if (diff === 0) return { tone: "same", text: "no change" };
    return {
      tone: diff > 0 ? "up" : "down",
      text: `${diff > 0 ? "up" : "down"} from ${previous}`,
    };
  }
  const percent = Math.round(((current - previous) / previous) * 100);
  if (Math.abs(percent) < 5) return { tone: "same", text: "about the same" };
  return {
    tone: percent > 0 ? "up" : "down",
    text: `${percent > 0 ? "up" : "down"} ${Math.abs(percent)}%`,
  };
}

/** Position: lower is better, so moving from 20 to 12 is "up". */
export function positionChange(current: number, previous: number): PlainChange {
  if (current <= 0 || previous <= 0) return { tone: "same", text: "no change" };
  const diff = previous - current;
  if (Math.abs(diff) < 1) return { tone: "same", text: "about the same" };
  const places = Math.round(Math.abs(diff));
  return {
    tone: diff > 0 ? "up" : "down",
    text: `${diff > 0 ? "up" : "down"} ${places} place${places === 1 ? "" : "s"}`,
  };
}

/** Where a position lands on Google, in words a site owner understands. */
export function plainPosition(position: number): string {
  const rounded = Math.round(position);
  if (rounded <= 0) return "not on Google yet";
  if (rounded <= 3) return "at the top of Google";
  if (rounded <= 10) return "on Google's first page";
  if (rounded <= 20) return "on Google's second page";
  return `on page ${Math.ceil(rounded / 10)} of Google`;
}

/** One-sentence summary of the month. */
export function googleHeadline(current: Totals, previous: Totals): string {
  if (current.impressions === 0) {
    return "Google hasn't shown your site in search results in the last 28 days.";
  }
  const people = current.clicks === 1 ? "person" : "people";
  const shown = `Google showed your site ${current.impressions.toLocaleString("en-US")} times and ${current.clicks.toLocaleString("en-US")} ${people} clicked through.`;
  const trend = countChange(current.impressions, previous.impressions);
  const clicks = countChange(current.clicks, previous.clicks);
  if (trend.tone === "up" && clicks.tone === "down") {
    return `${shown} You're showing up more often, but fewer people click. The quick wins below help with that.`;
  }
  if (trend.tone === "up") return `${shown} You're getting seen more often.`;
  if (trend.tone === "down")
    return `${shown} You're being seen less than before.`;
  return shown;
}

/**
 * The searches closest to a click-worthy spot: one row per search phrase,
 * most-seen first. Rows come pre-filtered to positions 5..20.
 */
export function quickWins(
  rows: QuickWinRow[],
  limit = QUICK_WIN_LIMIT,
): QuickWin[] {
  const best = new Map<string, QuickWinRow>();
  for (const row of rows) {
    const query = row.query.trim();
    if (!query) continue;
    const seen = best.get(query);
    if (!seen || row.impressions > seen.impressions) best.set(query, row);
  }
  return sort(
    [...best.values()],
    (a, b) => b.impressions - a.impressions || a.position - b.position,
  )
    .slice(0, limit)
    .map((row) => ({
      query: row.query.trim(),
      page: row.page,
      impressions: row.impressions,
      position: Math.round(row.position),
      where: plainPosition(row.position),
    }));
}

/** Short label for a page: "your home page" or its path ("/blog/x"). */
export function shortPage(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.pathname === "/" ? "your home page" : parsed.pathname;
  } catch {
    return url;
  }
}
