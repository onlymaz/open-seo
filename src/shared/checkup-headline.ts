import { plainIssue } from "./checkup";

const SINGULAR_VERB: Record<string, string> = {
  have: "has",
  are: "is",
  "aren't": "isn't",
  were: "was",
  share: "shares",
  lead: "leads",
  bounce: "bounces",
  redirect: "redirects",
  send: "sends",
  skip: "skips",
  point: "points",
};

/** The problem in plain words, with its number: "1 page has no title". */
export function plainHeadline(issueType: string, count: number): string {
  const plain = plainIssue(issueType);
  if (!plain) return issueType;
  // "{n} page(s) have…" → "1 page has…" / "3 pages have…".
  return plain.headline
    .replaceAll("{n}", String(count))
    .replace(
      /\(s\)( on your site)? ([a-z']+)/,
      (_, where: string = "", verb: string) =>
        count === 1
          ? `${where} ${SINGULAR_VERB[verb] ?? verb}`
          : `s${where} ${verb}`,
    );
}
