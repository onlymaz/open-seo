import { plainIssue, type CheckupIssueGroup } from "@/shared/checkup";
import { plainHeadline } from "@/shared/checkup-headline";

// Building blocks for the HTML reports the app writes itself (the check-up
// download and the saved site report). Agents write their own documents.

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export type ReportIssue = CheckupIssueGroup & { samplePages: string[] };

/** One problem in plain words: why it matters, how to fix it, example pages. */
export function issueHtml(issue: ReportIssue): string {
  const plain = plainIssue(issue.issueType);
  const steps = (plain?.steps ?? [])
    .map((step) => `<li>${escapeHtml(step)}</li>`)
    .join("");
  const pages = issue.samplePages
    .map((url) => `<li>${escapeHtml(url)}</li>`)
    .join("");
  return `<section class="item ${issue.severity}">
  <h3>${escapeHtml(plainHeadline(issue.issueType, issue.count))}</h3>
  <p>${escapeHtml(plain?.why ?? "")}</p>
  <p class="meta">About ${plain?.minutes ?? "?"} min · ${plain?.owner === "web-developer" ? "Ask your web developer" : "You can do this yourself"}</p>
  ${steps ? `<h4>How to fix it</h4><ol>${steps}</ol>` : ""}
  ${pages ? `<h4>Example pages</h4><ul class="pages">${pages}</ul>` : ""}
</section>`;
}

export const REPORT_STYLES = `
body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#1f2937;background:#fff;margin:0;padding:32px 16px;line-height:1.55}
main{max-width:760px;margin:0 auto}
.score{display:flex;gap:20px;align-items:center;border:1px solid #e5e7eb;border-radius:16px;padding:20px;margin:16px 0 24px}
.ring{width:84px;height:84px;flex:none;border-radius:50%;background:#e8f1fd;color:#1d4ed8;display:flex;align-items:center;justify-content:center;font-size:30px;font-weight:600}
.item{border-radius:16px;padding:16px 20px;margin:12px 0}
.item.critical{background:#fdecec}.item.warning{background:#fff4dd}.item.info{background:#e8f1fd}
.item h3{font-size:18px;margin:0 0 6px}.item h4{font-size:14px;margin:12px 0 4px}
.meta{font-size:13px;color:#4b5563}.pages{font-size:12px;color:#4b5563;word-break:break-all}
footer{margin-top:32px;font-size:12px;color:#6b7280}
@media print{body{padding:0}.item{break-inside:avoid}}`;
