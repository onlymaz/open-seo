function bareHost(value: string): string | null {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed.startsWith("sc-domain:")) {
    return trimmed.slice("sc-domain:".length).replace(/^www\./, "") || null;
  }
  try {
    const withScheme = /^[a-z]+:\/\//.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    return new URL(withScheme).hostname.replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

/**
 * False only when a Search Console property clearly belongs to a different
 * site than the project's domain ("sc-domain:a.com" or "https://www.a.com/"
 * against "b.com"). A subdomain of either side counts as the same site, and
 * anything unreadable or missing gives no warning.
 */
export function gscPropertyMatchesDomain(
  property: string,
  projectDomain: string | null | undefined,
): boolean {
  const site = bareHost(property);
  const project = projectDomain ? bareHost(projectDomain) : null;
  if (!site || !project) return true;
  return (
    site === project ||
    site.endsWith(`.${project}`) ||
    project.endsWith(`.${site}`)
  );
}
