/**
 * Which pages depend on DataForSEO. Site Audit, Reports, Context, the
 * dashboard, settings and the agency pages all work without it, so they never
 * mention it.
 *
 * Without a key, the pages here show a card in place of the page (the whole
 * page is DataForSEO data). Saved keywords and Backlinks still work in part
 * (stored lists, free backlink imports), so they keep the page and get a
 * banner instead.
 */
const DATA_ONLY_PAGES = new Map([
  ["keywords", "Keyword research"],
  ["rank-tracking", "Rank tracking"],
  ["local-seo", "Local SEO"],
  ["domain", "Domain overview"],
  ["brand-lookup", "Brand lookup"],
]);

const PARTLY_FREE_PAGES = ["saved", "backlinks"] as const;

const PAGE_PATTERN = /^\/p\/[^/]+\/([^/]+)(\/|$)/;

function projectPageSlug(pathname: string): string | null {
  return PAGE_PATTERN.exec(pathname)?.[1] ?? null;
}

export function pageNeedsDataforseo(pathname: string): boolean {
  const slug = projectPageSlug(pathname);
  return (
    dataOnlyPageTitle(pathname) !== null ||
    (PARTLY_FREE_PAGES as readonly (string | null)[]).includes(slug)
  );
}

/** The page's name when the whole page is DataForSEO data, else null. */
export function dataOnlyPageTitle(pathname: string): string | null {
  const slug = projectPageSlug(pathname);
  return slug === null ? null : (DATA_ONLY_PAGES.get(slug) ?? null);
}
