import {
  checkupScore,
  isCheckNote,
  scoreVerdict,
  sortForAction,
} from "@/shared/checkup";
import { escapeHtml, issueHtml, REPORT_STYLES } from "@/shared/report-html";
import type { CheckupView } from "@/serverFunctions/checkup";

/**
 * A standalone HTML report the owner can open, print to PDF, or send on. It
 * holds only what the check found; nothing is fetched when it is opened.
 */
export function buildCheckupReportHtml(checkup: CheckupView): string | null {
  const latest = checkup.latest;
  if (!latest) return null;
  const problems = sortForAction(
    checkup.issues.filter((issue) => !isCheckNote(issue.issueType)),
  );
  const score = checkupScore(problems, latest.pagesCrawled);
  const verdict = scoreVerdict(score);
  const site = escapeHtml(checkup.domain ?? latest.startUrl);
  const date = new Date(
    latest.completedAt ?? latest.startedAt,
  ).toLocaleDateString();

  const items = problems.map(issueHtml).join("\n");

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Website check-up: ${site} (${escapeHtml(date)})</title>
<style>${REPORT_STYLES}
</style></head>
<body><main>
<h1>Website check-up</h1>
<p>${site} · checked ${escapeHtml(date)} · ${latest.pagesCrawled} pages</p>
<div class="score"><div class="ring">${score}</div><div><strong>${escapeHtml(verdict.label)}</strong><br>${problems.length === 0 ? "No problems found." : `${problems.length} thing(s) to fix, most important first.`}</div></div>
${items ? `<h2>What to fix</h2>${items}` : ""}
<footer>Score: 100 minus a fixed amount per problem type (critical 15, warning 6, minor 2), scaled by how much of the site it affects. Only problems found on your own pages are listed.</footer>
</main></body></html>`;
}

export function downloadCheckupReport(checkup: CheckupView): boolean {
  const html = buildCheckupReportHtml(checkup);
  if (!html) return false;
  const blob = new Blob([html], { type: "text/html" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const site = (checkup.domain ?? "website").replace(/[^a-z0-9.-]/gi, "-");
  link.href = url;
  link.download = `checkup-${site}-${new Date().toISOString().slice(0, 10)}.html`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
