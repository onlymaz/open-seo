import { AUDIT_RULE_SET_VERSION } from "@/shared/audit-issues";
import { AI_SCORING_VERSION } from "./ai-prompt-contract";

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
    | "google_ads_keywords"
    | "bing_backlinks"
    | "backlink_graph"
    | "ai_visibility_evaluator"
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
  version?: string;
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
    version: AUDIT_RULE_SET_VERSION,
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
    providerId: "official/google-ads-direct",
    capability: "google_ads_keywords",
    supportedRegions: ["global"],
    costModel: "free_oauth",
    timeoutMs: 30_000,
    rateLimitPerMinute: 60,
    licenseClass: "customer_authorized",
    legalUsePolicy: "customer_owned_only",
  },
  {
    providerId: "first-party/backlink-graph",
    capability: "backlink_graph",
    supportedRegions: ["global"],
    costModel: "internal_compute",
    timeoutMs: 30_000,
    rateLimitPerMinute: 120,
    licenseClass: "first_party",
    legalUsePolicy: "commercial_api_allowed",
  },
  {
    providerId: "first-party/ai-visibility-evaluator",
    capability: "ai_visibility_evaluator",
    supportedRegions: ["global"],
    costModel: "internal_compute",
    timeoutMs: 15_000,
    rateLimitPerMinute: 240,
    licenseClass: "first_party",
    legalUsePolicy: "commercial_api_allowed",
    version: AI_SCORING_VERSION,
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
