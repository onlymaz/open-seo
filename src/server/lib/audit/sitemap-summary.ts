const LOC_TAG_RE = /<loc>\s*([^<\s]{1,2048})\s*<\/loc>/gi;

/** What a fetched sitemap holds: its kind, how many URLs, and the first few. */
export function summarizeSitemap(
  contentType: string | null,
  body: string,
  maxSampleUrls: number,
) {
  const trimmed = body.trimStart().toLowerCase();
  const isXmlLike =
    Boolean(contentType?.toLowerCase().includes("xml")) ||
    trimmed.startsWith("<?xml") ||
    trimmed.startsWith("<urlset") ||
    trimmed.startsWith("<sitemapindex");
  const sitemapType: "urlset" | "sitemapindex" | "unknown" = trimmed.includes(
    "<sitemapindex",
  )
    ? "sitemapindex"
    : trimmed.includes("<urlset")
      ? "urlset"
      : "unknown";
  const urls = isXmlLike
    ? [...body.matchAll(LOC_TAG_RE)].map((match) => match[1])
    : [];
  return {
    isXmlLike,
    sitemapType,
    locCount: urls.length,
    sampleUrls: urls.slice(0, maxSampleUrls),
  };
}
