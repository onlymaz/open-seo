import {
  checkupScore,
  isCheckNote,
  scoreVerdict,
  sortForAction,
} from "@/shared/checkup";
import {
  countChange,
  googleHeadline,
  positionChange,
  quickWins,
  shortPage,
} from "@/shared/google-results";
import {
  escapeHtml,
  issueHtml,
  REPORT_STYLES,
  type ReportIssue,
} from "@/shared/report-html";

type GoogleTotals = { clicks: number; impressions: number; position: number };

export type SiteReportData = {
  site: string;
  /** The portal's own name, so a white-label report carries no other brand. */
  brandName: string;
  createdAt: Date;
  checkup: {
    checkedAt: string;
    pagesCrawled: number;
    issues: ReportIssue[];
  } | null;
  google: {
    startDate: string;
    endDate: string;
    totals: GoogleTotals;
    previous: GoogleTotals;
    topSearches: {
      query: string;
      clicks: number;
      impressions: number;
      position: number;
    }[];
    nearTop: {
      query: string;
      page: string;
      clicks: number;
      impressions: number;
      position: number;
    }[];
  } | null;
  approved: {
    page: string;
    currentTitle: string | null;
    suggestedTitle: string | null;
    currentDescription: string | null;
    suggestedDescription: string | null;
  }[];
};

/** "2026-12-15" or an ISO time → "15 December 2026", the same for every reader. */
export function reportDate(value: string | Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));
}

const number = (value: number) => value.toLocaleString("en-US");

function tile(label: string, value: string, change: string) {
  return `<div class="tile"><div class="label">${label}</div><div class="value">${value}</div><div class="meta">${escapeHtml(change)}</div></div>`;
}

function googleHtml(google: NonNullable<SiteReportData["google"]>): string {
  const { totals, previous } = google;
  const searches = google.topSearches
    .map(
      (row) =>
        `<tr><td>${escapeHtml(row.query)}</td><td class="n">${number(row.clicks)}</td><td class="n">${number(row.impressions)}</td><td class="n">${row.position.toFixed(1)}</td></tr>`,
    )
    .join("");
  const wins = quickWins(google.nearTop)
    .map(
      (win) =>
        `<li><strong>${escapeHtml(win.query)}</strong>: ${escapeHtml(shortPage(win.page))} is ${escapeHtml(win.where)}, seen ${number(win.impressions)} times.</li>`,
    )
    .join("");
  // The sentence points at the quick wins, so drop that part without any.
  const headline = wins
    ? googleHeadline(totals, previous)
    : googleHeadline(totals, previous).replace(
        " The quick wins below help with that.",
        "",
      );
  return `<h2>How people find you on Google</h2>
<p class="meta">${reportDate(google.startDate)} to ${reportDate(google.endDate)}, compared with the same number of days before. Source: Google Search Console.</p>
<p>${escapeHtml(headline)}</p>
<div class="tiles">
${tile("Visitors from Google", number(totals.clicks), countChange(totals.clicks, previous.clicks).text)}
${tile("Times shown on Google", number(totals.impressions), countChange(totals.impressions, previous.impressions).text)}
${tile("Average position", totals.impressions > 0 ? totals.position.toFixed(1) : "–", positionChange(totals.position, previous.position).text)}
</div>
${searches ? `<h3>Your top searches</h3><table><thead><tr><th>Search</th><th class="n">Clicks</th><th class="n">Shown</th><th class="n">Position</th></tr></thead><tbody>${searches}</tbody></table>` : ""}
${wins ? `<h3>Quick wins: searches you almost win</h3><ul>${wins}</ul>` : ""}`;
}

function checkupHtml(checkup: NonNullable<SiteReportData["checkup"]>): string {
  const problems = sortForAction(
    checkup.issues.filter((issue) => !isCheckNote(issue.issueType)),
  );
  const score = checkupScore(problems, checkup.pagesCrawled);
  return `<h2>Website check-up</h2>
<p class="meta">Checked ${reportDate(checkup.checkedAt)} · ${number(checkup.pagesCrawled)} ${checkup.pagesCrawled === 1 ? "page" : "pages"}</p>
<div class="score"><div class="ring">${score}</div><div><strong>${escapeHtml(scoreVerdict(score).label)}</strong><br>${problems.length === 0 ? "No problems found." : `${problems.length} ${problems.length === 1 ? "thing" : "things"} to fix, most important first.`}</div></div>
${problems.map(issueHtml).join("\n")}`;
}

function beforeAfter(
  label: string,
  before: string | null,
  after: string | null,
) {
  if (!after) return "";
  return `<tr><th>${label}</th><td>${before ? escapeHtml(before) : "<em>Missing</em>"}</td><td><strong>${escapeHtml(after)}</strong></td></tr>`;
}

function approvedHtml(approved: SiteReportData["approved"]): string {
  const items = approved
    .map(
      (row) =>
        `<h3>${escapeHtml(row.page)}</h3><table><thead><tr><th></th><th>At the time of the check</th><th>Approved suggestion</th></tr></thead><tbody>${beforeAfter("Title", row.currentTitle, row.suggestedTitle)}${beforeAfter("Description", row.currentDescription, row.suggestedDescription)}</tbody></table>`,
    )
    .join("\n");
  return `<h2>Approved improvements</h2>
<p class="meta">You approved these suggestions. Approved does not mean live: check the pages to see which are in place.</p>
${items}`;
}

/** One printable page of real data. A section without data is left out. */
export function buildSiteReportHtml(data: SiteReportData): string {
  const site = escapeHtml(data.site);
  const brand = escapeHtml(data.brandName);
  const created = reportDate(data.createdAt);
  const sections = [
    data.google ? googleHtml(data.google) : "",
    data.checkup ? checkupHtml(data.checkup) : "",
    data.approved.length > 0 ? approvedHtml(data.approved) : "",
  ].filter(Boolean);

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Website report: ${site} (${created})</title>
<style>${REPORT_STYLES}
h1{font-size:30px;margin:4px 0}h2{font-size:22px;margin:40px 0 4px}h3{font-size:16px;margin:20px 0 6px}
.brand{color:#1463ff;font-weight:600;font-size:14px;margin:0}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:16px 0}
.tile{background:#e8f1fd;border-radius:16px;padding:14px 16px;break-inside:avoid}.tile .label{font-size:13px}.tile .value{font-size:26px;font-weight:700}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:8px;border-bottom:1px solid #e5e7eb;vertical-align:top;overflow-wrap:anywhere}.n{text-align:right;white-space:nowrap}
</style></head>
<body><main>
<p class="brand">${brand}</p>
<h1>Website report</h1>
<p>${site} · ${created}</p>
${sections.join("\n")}
<footer>Made with ${brand} from this website’s own data.</footer>
</main></body></html>`;
}

/** Short plain text for the report list, link previews and AI agents. */
export function siteReportSummary(data: SiteReportData): string {
  const parts: string[] = [];
  if (data.google) {
    const { clicks, impressions } = data.google.totals;
    parts.push(
      `Google showed the site ${number(impressions)} times with ${number(clicks)} ${clicks === 1 ? "click" : "clicks"} from ${reportDate(data.google.startDate)} to ${reportDate(data.google.endDate)}.`,
    );
  }
  if (data.checkup) {
    const problems = data.checkup.issues.filter(
      (issue) => !isCheckNote(issue.issueType),
    );
    parts.push(
      `Website check-up score ${checkupScore(problems, data.checkup.pagesCrawled)} of 100 with ${problems.length} ${problems.length === 1 ? "thing" : "things"} to fix.`,
    );
  }
  return parts.join(" ");
}
