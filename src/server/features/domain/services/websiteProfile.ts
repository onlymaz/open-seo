import { z } from "zod";
import { fetchPublicHtmlWithRedirects } from "@/server/api/v1/onPageFetch";
import {
  buildCacheKey,
  CACHE_TTL,
  getCached,
  setCached,
} from "@/server/lib/r2-cache";
import {
  domainRegistrationSchema,
  getDomainRegistration,
} from "./domainRegistration";
import { detectTechnologies } from "./technologyDetection";

const websiteProfileSchema = z.object({
  checkedAt: z.string(),
  registration: domainRegistrationSchema,
  /** Null when the home page could not be read. */
  technologies: z
    .array(z.object({ name: z.string(), category: z.string() }))
    .nullable(),
});

export type WebsiteProfile = z.infer<typeof websiteProfileSchema>;

async function readTechnologies(hostname: string) {
  try {
    const page = await fetchPublicHtmlWithRedirects(`https://${hostname}/`);
    // An error or bot-check page says nothing about how the site is built.
    if (page.statusCode >= 400) return null;
    return detectTechnologies(page.html, page.headers);
  } catch {
    return null;
  }
}

/** Who runs a domain's registration and what its home page is built with. Free. */
export async function getWebsiteProfile(
  hostname: string,
): Promise<WebsiteProfile> {
  const cacheKey = await buildCacheKey("website-profile", { hostname });
  const cached = websiteProfileSchema.safeParse(await getCached(cacheKey));
  if (cached.success) return cached.data;

  const [registration, technologies] = await Promise.all([
    getDomainRegistration(hostname),
    readTechnologies(hostname),
  ]);
  const profile = {
    checkedAt: new Date().toISOString(),
    registration,
    technologies,
  };
  if (technologies && registration.status !== "unavailable") {
    await setCached(cacheKey, profile, CACHE_TTL.researchResult);
  }
  return profile;
}
