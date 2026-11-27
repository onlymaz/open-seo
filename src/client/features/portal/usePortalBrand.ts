import { useEffect, useRef } from "react";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { getPortalBrand } from "@/serverFunctions/portal";
import { DEFAULT_PORTAL_BRAND, type PortalBrandConfig } from "@/shared/portal";

import { BRAND_NAME } from "@/shared/brand";
const portalBrandQueryOptions = () =>
  queryOptions({
    queryKey: ["portal", "brand"] as const,
    queryFn: () => getPortalBrand(),
    staleTime: 60_000,
    placeholderData: DEFAULT_PORTAL_BRAND,
  });

/**
 * Returns the configured white-label portal branding with safe defaults, and
 * keeps the document title suffix and optional custom favicon synchronized.
 */
export function usePortalBrand(): PortalBrandConfig {
  const { data } = useQuery(portalBrandQueryOptions());
  const brand = data ?? DEFAULT_PORTAL_BRAND;
  const previousBrandRef = useRef<string>(DEFAULT_PORTAL_BRAND.brandName);

  useEffect(() => {
    if (typeof document === "undefined" || !brand.brandName) return;

    const candidates = Array.from(
      new Set([
        previousBrandRef.current,
        DEFAULT_PORTAL_BRAND.brandName,
        BRAND_NAME,
      ]),
    );
    for (const prev of candidates) {
      const suffix = ` - ${prev}`;
      if (document.title.endsWith(suffix)) {
        document.title = `${document.title.slice(0, -suffix.length)} - ${brand.brandName}`;
        break;
      }
      if (document.title === prev) {
        document.title = brand.brandName;
        break;
      }
    }
    previousBrandRef.current = brand.brandName;
  }, [brand.brandName]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const customLogo = brand.logoUrl?.trim();
    const iconHref = customLogo || "/favicon-32x32.png";
    const links = document.querySelectorAll<HTMLLinkElement>(
      'link[rel="icon"][sizes="32x32"], link[rel="icon"][sizes="16x16"]',
    );
    links.forEach((link) => {
      if (customLogo) {
        link.href = iconHref;
      } else {
        const size = link.getAttribute("sizes");
        link.href =
          size === "16x16" ? "/favicon-16x16.png" : "/favicon-32x32.png";
      }
    });
  }, [brand.logoUrl]);

  return brand;
}
