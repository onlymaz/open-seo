/** A readable site name from a URL: "https://www.acme-shop.ie/" → "Acme Shop". */
export function siteNameFromUrl(rawUrl: string): string {
  try {
    const label = new URL(rawUrl).hostname.replace(/^www\./, "").split(".")[0];
    const words = label.split(/[-_]+/).filter(Boolean);
    if (words.length === 0) return "Your site";
    return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  } catch {
    return "Your site";
  }
}
