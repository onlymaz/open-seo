/**
 * The Website check-up: the site audit, said in plain words for someone who
 * is not an SEO specialist.
 *
 * Everything here is deterministic and works without any paid service. Each
 * issue type from the audit engine gets a headline a business owner
 * understands, why it matters to them, the steps to fix it, roughly how long
 * that takes, and who usually does it. The score is a fixed formula over the
 * audit's own counts, so the same audit always gets the same score.
 */
import { sort } from "remeda";
import { CRAWL_STOP_ISSUE_TYPES } from "./audit-issues";
import type { AUDIT_ISSUE_TYPES, IssueSeverity } from "./audit-issues";

type FixOwner = "you" | "web-developer";

type PlainIssue = {
  /** {n} is replaced by the number of affected pages. */
  headline: string;
  why: string;
  steps: string[];
  minutes: number;
  owner: FixOwner;
};

const CRAWLER_HELP =
  'Ask whoever runs your website hosting to allow the "OpenSEO-Audit" visitor, then check again.';

/** Plain-language copy for every issue type the audit engine can raise. */
export const PLAIN_ISSUES: Record<keyof typeof AUDIT_ISSUE_TYPES, PlainIssue> =
  {
    "blocked-page": {
      headline: "{n} page(s) blocked our check",
      why: "Your site's security turned our checker away. Google's visitors may be slowed down in the same way.",
      steps: [CRAWLER_HELP],
      minutes: 15,
      owner: "web-developer",
    },
    "javascript-rendering-suspected": {
      headline: "{n} page(s) may look empty to Google",
      why: "These pages only show their text after code runs in the browser. Google sometimes sees a blank page.",
      steps: [
        "Ask your web developer whether the page text is in the page itself (server-side rendering).",
        "If it isn't, they can turn on server-side rendering or pre-rendering for these pages.",
      ],
      minutes: 120,
      owner: "web-developer",
    },
    "rate-limited-page": {
      headline: "{n} page(s) refused to load during the check",
      why: 'Your server said "too many requests" and stopped answering, so these pages weren\'t checked.',
      steps: [CRAWLER_HELP],
      minutes: 15,
      owner: "web-developer",
    },
    "crawl-rate-limited": {
      headline: "The check stopped early",
      why: "Your server started refusing requests, so part of your site wasn't checked.",
      steps: [CRAWLER_HELP, "Or wait an hour and click Check again."],
      minutes: 15,
      owner: "web-developer",
    },
    "crawl-time-limit": {
      headline: "The check ran out of time",
      why: "Your site is large, so the check stopped before reaching every page.",
      steps: [
        "Click Check again later. The check covers the most important pages first.",
      ],
      minutes: 1,
      owner: "you",
    },
    "crawl-credits-exhausted": {
      headline: "The check stopped at its cost limit",
      why: "Part of your site wasn't checked.",
      steps: ["Click Check again."],
      minutes: 1,
      owner: "you",
    },
    "crawl-page-limit": {
      headline: "Only part of your site was checked",
      why: "Your site has more pages than this check covers.",
      steps: [
        "This is normal for bigger sites. The most important pages were checked first.",
      ],
      minutes: 0,
      owner: "you",
    },
    "server-error": {
      headline: "{n} page(s) are crashing",
      why: "Visitors and Google see an error instead of your page. Google stops showing pages that keep failing.",
      steps: [
        "Open each page below in your browser to confirm it fails.",
        "Send the list to your web developer or hosting support. They can see the cause in the server logs.",
      ],
      minutes: 60,
      owner: "web-developer",
    },
    "broken-internal-link": {
      headline: "{n} link(s) on your site lead to a missing page",
      why: "Visitors who click them hit a dead end, and Google sees a site that isn't looked after.",
      steps: [
        "Open the page that has the link.",
        "Change the link to the right page, or remove it.",
      ],
      minutes: 10,
      owner: "you",
    },
    "missing-title": {
      headline: "{n} page(s) have no title",
      why: "The title is the blue headline people click in Google. Without one, Google invents its own, or skips the page.",
      steps: [
        "In your website editor, open the page's SEO or page settings.",
        "Add a title of 30–60 characters that says what the page is about, plus your brand name.",
      ],
      minutes: 5,
      owner: "you",
    },
    "broken-page": {
      headline: "{n} page(s) can't be found (404)",
      why: 'People and Google who arrive here see "page not found".',
      steps: [
        "If the page moved, set up a redirect from the old address to the new one.",
        "If it's gone for good, remove the links that point to it.",
      ],
      minutes: 10,
      owner: "you",
    },
    "duplicate-title": {
      headline: "{n} page(s) share the same title",
      why: "Google can't tell these pages apart, so it may show the wrong one or neither.",
      steps: [
        "Give each page its own title that describes what's special about it.",
      ],
      minutes: 5,
      owner: "you",
    },
    "duplicate-meta-description": {
      headline: "{n} page(s) share the same description",
      why: "The description is the grey text under your link in Google. Copies make your results look the same.",
      steps: ["Write a different 1–2 sentence description for each page."],
      minutes: 5,
      owner: "you",
    },
    "duplicate-content": {
      headline: "{n} page(s) have the same content",
      why: "Google picks one copy and hides the others, so your effort splits across pages.",
      steps: [
        "Keep the best page and remove or merge the copies.",
        "If you need both, ask your web developer to add a canonical tag pointing to the main one.",
      ],
      minutes: 30,
      owner: "you",
    },
    "missing-meta-description": {
      headline: "{n} page(s) have no description",
      why: "The description is the grey text under your link in Google. A good one gets more people to click.",
      steps: [
        "In your website editor, open the page's SEO settings.",
        "Write 1–2 sentences (70–160 characters) saying what the visitor gets on this page.",
      ],
      minutes: 5,
      owner: "you",
    },
    "missing-h1": {
      headline: "{n} page(s) have no main heading",
      why: "The main heading tells visitors and Google what the page is about at a glance.",
      steps: [
        "Add one big heading at the top of the page (Heading 1 in your editor).",
      ],
      minutes: 3,
      owner: "you",
    },
    "multiple-h1": {
      headline: "{n} page(s) have more than one main heading",
      why: "Several main headings blur what the page is about.",
      steps: ["Keep one Heading 1 and change the others to Heading 2."],
      minutes: 3,
      owner: "you",
    },
    "redirect-chain": {
      headline: "{n} link(s) bounce through several redirects",
      why: "Each extra hop slows visitors down and wastes Google's time on your site.",
      steps: ["Update the links to point straight at the final page address."],
      minutes: 10,
      owner: "you",
    },
    "redirect-loop": {
      headline: "{n} page(s) redirect in a circle",
      why: "The page never loads. Visitors and Google give up.",
      steps: ["Send the list to your web developer to fix the redirect rules."],
      minutes: 30,
      owner: "web-developer",
    },
    "canonical-conflict": {
      headline: "{n} page(s) send Google mixed signals",
      why: "The page says its main version is somewhere else that doesn't work, so Google may ignore it.",
      steps: [
        "Ask your web developer to check the canonical tag on these pages.",
      ],
      minutes: 20,
      owner: "web-developer",
    },
    "thin-content": {
      headline: "{n} page(s) have very little text",
      why: "Google rarely shows pages with only a few lines, because they don't answer anyone's question.",
      steps: [
        "Add useful text: what you offer, who it's for, prices, common questions.",
        "Aim for at least 300 words where it makes sense.",
      ],
      minutes: 30,
      owner: "you",
    },
    "images-missing-alt": {
      headline: "{n} page(s) have images with no description",
      why: "Google and blind visitors can't see images. A short description (alt text) tells them what's there.",
      steps: [
        "In your editor, click each image and fill in its alt text.",
        'Describe the image in a few words, for example "red running shoes, side view".',
      ],
      minutes: 10,
      owner: "you",
    },
    "orphan-page": {
      headline: "{n} page(s) aren't linked from anywhere",
      why: "Nobody can click through to these pages, so Google treats them as unimportant.",
      steps: ["Link to each page from your menu or a related page."],
      minutes: 10,
      owner: "you",
    },
    "no-outgoing-links": {
      headline: "{n} page(s) are a dead end",
      why: "Visitors have nowhere to go next, and Google can't continue to your other pages.",
      steps: [
        "Add a few links to related pages, such as your services or contact page.",
      ],
      minutes: 5,
      owner: "you",
    },
    "title-too-long": {
      headline: "{n} page title(s) are too long",
      why: "Google cuts titles after about 60 characters, so people see a broken headline.",
      steps: [
        "Open the page's SEO settings.",
        "Shorten the title to under 60 characters, keeping the most important words first.",
      ],
      minutes: 3,
      owner: "you",
    },
    "title-too-short": {
      headline: "{n} page title(s) are very short",
      why: "A one- or two-word title wastes the most visible spot in Google.",
      steps: [
        "Expand the title to 30–60 characters: what the page offers, plus your brand.",
      ],
      minutes: 3,
      owner: "you",
    },
    "meta-description-too-long": {
      headline: "{n} description(s) are too long",
      why: "Google cuts descriptions after about 160 characters, so people see an unfinished sentence.",
      steps: [
        "Open the page's SEO settings.",
        "Shorten the description to under 160 characters.",
      ],
      minutes: 3,
      owner: "you",
    },
    "meta-description-too-short": {
      headline: "{n} description(s) are very short",
      why: "A short description gives people little reason to click.",
      steps: [
        "Expand it to 70–160 characters about what the visitor gets on the page.",
      ],
      minutes: 3,
      owner: "you",
    },
    "heading-order-skip": {
      headline: "{n} page(s) skip heading levels",
      why: "Headings jump (for example from Heading 1 to Heading 3), which makes the page harder to scan.",
      steps: ["Use Heading 2 under Heading 1, and Heading 3 under Heading 2."],
      minutes: 5,
      owner: "you",
    },
    "slow-response": {
      headline: "{n} page(s) were slow to respond",
      why: "Slow pages lose visitors. This can vary between checks, so check again before acting.",
      steps: [
        "Click Check again. If the same pages stay slow, mention it to your hosting provider.",
        "Large images are a common cause: compress them before uploading.",
      ],
      minutes: 15,
      owner: "you",
    },
    "noindex-page": {
      headline: "{n} page(s) are hidden from Google on purpose",
      why: "These pages tell Google not to show them. That's fine for private pages, but bad if it's a page you want found.",
      steps: [
        "Look through the list. If any page should appear on Google, open its SEO settings and allow search engines to index it.",
      ],
      minutes: 5,
      owner: "you",
    },
    "canonicalized-page": {
      headline: "{n} page(s) point Google to another version",
      why: "Usually intended. Only a problem if this is the page you want Google to show.",
      steps: [
        "Check the list. If one is your main page, ask your web developer about its canonical tag.",
      ],
      minutes: 10,
      owner: "web-developer",
    },
    "deep-page": {
      headline: "{n} page(s) are buried deep in your site",
      why: "They take 5 or more clicks to reach from your homepage, so Google visits them less often.",
      steps: [
        "Link to them from your menu, homepage, or a main category page.",
      ],
      minutes: 10,
      owner: "you",
    },
  };

const CRAWL_STOP = new Set<string>(CRAWL_STOP_ISSUE_TYPES);

export type CheckupIssueGroup = {
  issueType: string;
  severity: IssueSeverity;
  count: number;
};

export function plainIssue(issueType: string): PlainIssue | null {
  return (PLAIN_ISSUES as Record<string, PlainIssue>)[issueType] ?? null;
}

export function plainHeadline(issueType: string, count: number): string {
  const plain = plainIssue(issueType);
  if (!plain) return issueType;
  return plain.headline.replaceAll("{n}", String(count));
}

/** Notes about the check itself (it stopped early), not problems with the site. */
export function isCheckNote(issueType: string): boolean {
  return CRAWL_STOP.has(issueType);
}

const SEVERITY_PENALTY: Record<IssueSeverity, number> = {
  critical: 15,
  warning: 6,
  info: 2,
};

/**
 * 0–100. Each problem type costs a fixed amount by severity, scaled between
 * half and full by how much of the site it affects. Check notes cost nothing.
 *
 *   penalty = severityPenalty × (0.5 + 0.5 × min(1, affected / pagesChecked))
 */
export function checkupScore(
  groups: CheckupIssueGroup[],
  pagesChecked: number,
): number {
  const pages = Math.max(1, pagesChecked);
  let penalty = 0;
  for (const group of groups) {
    if (isCheckNote(group.issueType)) continue;
    const share = Math.min(1, group.count / pages);
    penalty += SEVERITY_PENALTY[group.severity] * (0.5 + 0.5 * share);
  }
  return Math.max(0, Math.min(100, Math.round(100 - penalty)));
}

export function scoreVerdict(score: number): {
  label: string;
  tone: "success" | "info" | "warning" | "danger";
} {
  if (score >= 90)
    return { label: "Your site is in good shape", tone: "success" };
  if (score >= 70) return { label: "Your site needs some work", tone: "info" };
  if (score >= 50)
    return { label: "Your site needs attention", tone: "warning" };
  return { label: "Your site needs urgent fixes", tone: "danger" };
}

/** Problems first by severity, then by how many pages they affect. */
export function sortForAction<T extends CheckupIssueGroup>(groups: T[]): T[] {
  const order: Record<IssueSeverity, number> = {
    critical: 0,
    warning: 1,
    info: 2,
  };
  return sort(
    groups,
    (a, b) => order[a.severity] - order[b.severity] || b.count - a.count,
  );
}

type CheckupProgress = {
  fixed: string[];
  added: string[];
  improved: string[];
  worse: string[];
};

/** What changed between the previous completed check and this one. */
export function compareChecks(
  previous: CheckupIssueGroup[],
  current: CheckupIssueGroup[],
): CheckupProgress {
  const before = new Map(
    previous
      .filter((g) => !isCheckNote(g.issueType))
      .map((g) => [g.issueType, g.count]),
  );
  const now = new Map(
    current
      .filter((g) => !isCheckNote(g.issueType))
      .map((g) => [g.issueType, g.count]),
  );
  const progress: CheckupProgress = {
    fixed: [],
    added: [],
    improved: [],
    worse: [],
  };
  for (const [type, count] of before) {
    const after = now.get(type);
    if (after === undefined) progress.fixed.push(type);
    else if (after < count) progress.improved.push(type);
    else if (after > count) progress.worse.push(type);
  }
  for (const type of now.keys()) {
    if (!before.has(type)) progress.added.push(type);
  }
  return progress;
}
