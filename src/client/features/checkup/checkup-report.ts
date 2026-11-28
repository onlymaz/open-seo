import {
  checkupScore,
  isCheckNote,
  plainHeadline,
  plainIssue,
  scoreVerdict,
  sortForAction,
} from "@/shared/checkup";
import type { CheckupView } from "@/serverFunctions/checkup";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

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

  const items = problems
    .map((issue) => {
      const plain = plainIssue(issue.issueType);
      const steps = (plain?.steps ?? [])
        .map((step) => `<li>${escapeHtml(step)}</li>`)
        .join("");
      const pages = issue.samplePages
        .map((url) => `<li>${escapeHtml(url)}</li>`)
        .join("");
      return `<section class="item ${issue.severity}">
  <h2>${escapeHtml(plainHeadline(issue.issueType, issue.count))}</h2>
  <p>${escapeHtml(plain?.why ?? "")}</p>
  <p class="meta">About ${plain?.minutes ?? "?"} min · ${plain?.owner === "web-developer" ? "Ask your web developer" : "You can do this yourself"}</p>
  <h3>How to fix it</h3><ol>${steps}</ol>
  ${pages ? `<h3>Example pages</h3><ul class="pages">${pages}</ul>` : ""}
</section>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Website check-up: ${site} (${escapeHtml(date)})</title>
<style>
body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#1f2937;background:#fff;margin:0;padding:32px 16px;line-height:1.55}
main{max-width:760px;margin:0 auto}
.score{display:flex;gap:20px;align-items:center;border:1px solid #e5e7eb;border-radius:16px;padding:20px;margin:16px 0 24px}
.ring{width:84px;height:84px;border-radius:50%;background:#e8f1fd;color:#1d4ed8;display:flex;align-items:center;justify-content:center;font-size:30px;font-weight:600}
.item{border-radius:16px;padding:16px 20px;margin:12px 0}
.item.critical{background:#fdecec}.item.warning{background:#fff4dd}.item.info{background:#e8f1fd}
.item h2{font-size:18px;margin:0 0 6px}.item h3{font-size:14px;margin:12px 0 4px}
.meta{font-size:13px;color:#4b5563}.pages{font-size:12px;color:#4b5563;word-break:break-all}
footer{margin-top:32px;font-size:12px;color:#6b7280}
@media print{body{padding:0}.item{break-inside:avoid}}
</style></head>
<body><main>
<h1>Website check-up</h1>
<p>${site} · checked ${escapeHtml(date)} · ${latest.pagesCrawled} pages</p>
<div class="score"><div class="ring">${score}</div><div><strong>${escapeHtml(verdict.label)}</strong><br>${problems.length === 0 ? "No problems found." : `${problems.length} thing(s) to fix, most important first.`}</div></div>
${items}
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
