export type LicenseClass =
  | "first_party"
  | "customer_authorized"
  | "licensed"
  | "restricted_no_raw_resale";

interface ProviderAdapter {
  providerId: string;
  capability:
    | "site_audit"
    | "gsc_analytics"
    | "ga4_analytics"
    | "bing_backlinks"
    | "keywords_serp_backlinks_vendor"
    | "domain_rating_public";
  supportedRegions: readonly string[];
  costModel: "internal_compute" | "free_oauth" | "metered_api" | "public_free";
  timeoutMs: number;
  rateLimitPerMinute: number;
  licenseClass: LicenseClass;
  legalUsePolicy:
    | "commercial_api_allowed"
    | "customer_owned_only"
    | "gate_f_blocked_pending_written_terms"
    | "gate_f_blocked_legal_review_required";
}

const PROVIDER_CATALOG: readonly ProviderAdapter[] = [
  {
    providerId: "first-party/site-audit",
    capability: "site_audit",
    supportedRegions: ["global"],
    costModel: "internal_compute",
    timeoutMs: 300_000,
    rateLimitPerMinute: 60,
    licenseClass: "first_party",
    legalUsePolicy: "commercial_api_allowed",
  },
  {
    providerId: "official/google-search-console",
    capability: "gsc_analytics",
    supportedRegions: ["global"],
    costModel: "free_oauth",
    timeoutMs: 30_000,
    rateLimitPerMinute: 120,
    licenseClass: "customer_authorized",
    legalUsePolicy: "customer_owned_only",
  },
  {
    providerId: "official/google-analytics-4",
    capability: "ga4_analytics",
    supportedRegions: ["global"],
    costModel: "free_oauth",
    timeoutMs: 30_000,
    rateLimitPerMinute: 120,
    licenseClass: "customer_authorized",
    legalUsePolicy: "customer_owned_only",
  },
  {
    providerId: "official/bing-webmaster",
    capability: "bing_backlinks",
    supportedRegions: ["global"],
    costModel: "free_oauth",
    timeoutMs: 30_000,
    rateLimitPerMinute: 60,
    licenseClass: "customer_authorized",
    legalUsePolicy: "customer_owned_only",
  },
  {
    providerId: "vendor/dataforseo",
    capability: "keywords_serp_backlinks_vendor",
    supportedRegions: ["global"],
    costModel: "metered_api",
    timeoutMs: 60_000,
    rateLimitPerMinute: 120,
    licenseClass: "restricted_no_raw_resale",
    legalUsePolicy: "gate_f_blocked_pending_written_terms",
  },
  {
    providerId: "public/ahrefs-dr-free",
    capability: "domain_rating_public",
    supportedRegions: ["global"],
    costModel: "public_free",
    timeoutMs: 15_000,
    rateLimitPerMinute: 30,
    licenseClass: "restricted_no_raw_resale",
    legalUsePolicy: "gate_f_blocked_legal_review_required",
  },
];

export function listRegisteredProviders(): ProviderAdapter[] {
  return [...PROVIDER_CATALOG];
}
