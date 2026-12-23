export function toPublicAuditPage(row: {
  id: string;
  url: string;
  statusCode: number | null;
  redirectUrl: string | null;
  title: string | null;
  metaDescription: string | null;
  h1Count: number;
  wordCount: number;
  imagesTotal: number;
  imagesMissingAlt: number;
  fetchClass: string;
  responseTimeMs: number | null;
  isIndexable: boolean | null;
  crawlDepth: number | null;
  inSitemap: boolean | null;
  internalLinkCount: number | null;
  missingTitle: boolean;
}) {
  return {
    id: row.id,
    url: row.url,
    status_code: row.statusCode,
    redirect_url: row.redirectUrl,
    title: row.title,
    meta_description: row.metaDescription,
    h1_count: row.h1Count,
    word_count: row.wordCount,
    images_total: row.imagesTotal,
    images_missing_alt: row.imagesMissingAlt,
    fetch_class: row.fetchClass,
    response_time_ms: row.responseTimeMs,
    is_indexable: row.isIndexable,
    crawl_depth: row.crawlDepth,
    in_sitemap: row.inSitemap,
    internal_link_count: row.internalLinkCount,
    missing_title: row.missingTitle,
  };
}

function parseIssueDetails(detailsJson: string | null): unknown {
  if (!detailsJson) return null;
  try {
    return JSON.parse(detailsJson) as unknown;
  } catch {
    return null;
  }
}

export function toPublicAuditIssue(row: {
  id: string;
  pageUrl: string;
  issueType: string;
  severity: string;
  detailsJson: string | null;
}) {
  return {
    id: row.id,
    page_url: row.pageUrl,
    issue_type: row.issueType,
    severity: row.severity,
    details: parseIssueDetails(row.detailsJson),
  };
}
