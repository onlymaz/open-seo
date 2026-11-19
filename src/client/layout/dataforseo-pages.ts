/**
 * Which pages depend on DataForSEO, so the "add your DataForSEO key" prompt
 * appears only where it explains something. Site Audit, Reports, Context,
 * the dashboard, settings and the agency pages all work without the key; a
 * prompt there made free features look broken.
 */
const DATAFORSEO_PROJECT_PAGES = [
  "keywords",
  "saved",
  "rank-tracking",
  "local-seo",
  "domain",
  "backlinks",
  "brand-lookup",
] as const;

const DATAFORSEO_PAGE_PATTERN = new RegExp(
  `^/p/[^/]+/(${DATAFORSEO_PROJECT_PAGES.join("|")})(/|$)`,
);

export function pageNeedsDataforseo(pathname: string): boolean {
  return DATAFORSEO_PAGE_PATTERN.test(pathname);
}

const MODAL_DISMISSED_KEY = "openseo:dataforseo-modal-dismissed";

/** The modal is shown once; after that the page banner carries the message. */
export function isDataforseoModalDismissed(): boolean {
  try {
    return localStorage.getItem(MODAL_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function rememberDataforseoModalDismissed(): void {
  try {
    localStorage.setItem(MODAL_DISMISSED_KEY, "1");
  } catch {
    // Storage blocked (private window): the modal may show again. Harmless.
  }
}
