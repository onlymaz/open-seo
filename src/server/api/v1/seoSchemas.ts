import { z } from "zod";
import {
  GSC_DATE_RANGES,
  GSC_DIMENSIONS,
  GSC_FILTER_OPERATORS,
  GSC_MAX_ROW_LIMIT,
  GSC_SEARCH_TYPES,
} from "@/server/features/gsc/searchAnalytics";

const hasWhitespaceOrControl = (value: string) => {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 32 || code === 127) return true;
  }
  return false;
};

const httpUrlSchema = z
  .string()
  .trim()
  .url()
  .max(2048)
  .refine(
    (value) => /^https?:\/\//i.test(value),
    "URL must use http:// or https://",
  );

const researchScopeSchema = z
  .enum(["exact_url", "subfolder", "domain", "subdomains"])
  .optional()
  .default("domain");

export const onPageAnalyzeRequestSchema = z.object({
  url: httpUrlSchema,
});

export const aiEvaluateRequestSchema = z.object({
  model_id: z.string().trim().min(1).max(120),
  answer_text: z.string().trim().min(1).max(50_000),
  cited_urls: z.array(httpUrlSchema).max(100).optional().default([]),
  target_brands: z
    .array(z.string().trim().min(1).max(120))
    .max(20)
    .optional()
    .default([]),
  target_domain: z.string().trim().max(255).optional().default(""),
  observed_at: z.string().trim().max(64).optional(),
});

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

export const gscPerformanceRequestSchema = z.object({
  project_id: z.string().trim().min(1).max(120),
  dimensions: z.array(z.enum(GSC_DIMENSIONS)).min(1).max(4).optional(),
  date_range: z.enum(GSC_DATE_RANGES).optional(),
  start_date: isoDateSchema.optional(),
  end_date: isoDateSchema.optional(),
  filters: z
    .array(
      z.object({
        dimension: z.enum(GSC_DIMENSIONS),
        operator: z.enum(GSC_FILTER_OPERATORS),
        expression: z.string().trim().min(1).max(500),
      }),
    )
    .max(10)
    .optional(),
  row_limit: z.number().int().min(1).max(GSC_MAX_ROW_LIMIT).optional(),
  start_row: z.number().int().min(0).max(25_000).optional(),
  type: z.enum(GSC_SEARCH_TYPES).optional(),
  data_state: z.enum(["all", "final"]).optional(),
});

export const gscInspectRequestSchema = z.object({
  project_id: z.string().trim().min(1).max(120),
  urls: z.array(httpUrlSchema).min(1).max(10),
  language_code: z.string().trim().min(2).max(16).optional(),
});

export const bingBacklinksImportRequestSchema = z.object({
  target: z.string().trim().min(1).max(255),
  api_key: z
    .string()
    .trim()
    .min(8)
    .max(256)
    .refine(
      (v) => !hasWhitespaceOrControl(v),
      "API key must not contain whitespace or control characters",
    )
    .optional(),
});

export const verifyBacklinkRequestSchema = z.object({
  target: z.string().trim().min(1).max(255),
  source_url: httpUrlSchema,
});

export const backlinkGraphQuerySchema = z.object({
  target_domain: z.string().trim().min(1).max(255),
  limit: z.coerce.number().int().min(1).max(200).optional().default(100),
});

export const googleAdsDirectRequestSchema = z.object({
  customer_id: z
    .string()
    .trim()
    .transform((v) => v.replaceAll("-", ""))
    .refine((v) => /^\d{6,16}$/.test(v), "Invalid Google Ads customer_id"),
  access_token: z
    .string()
    .trim()
    .min(10)
    .max(4096)
    .refine(
      (v) => !hasWhitespaceOrControl(v),
      "Token must not contain whitespace or control characters",
    ),
  developer_token: z
    .string()
    .trim()
    .min(5)
    .max(512)
    .refine(
      (v) => !hasWhitespaceOrControl(v),
      "Token must not contain whitespace or control characters",
    )
    .optional(),
  login_customer_id: z
    .string()
    .trim()
    .transform((v) => v.replaceAll("-", ""))
    .refine((v) => /^\d{6,16}$/.test(v), "Invalid login_customer_id")
    .optional(),
  mode: z
    .enum(["historical_metrics", "keyword_ideas"])
    .optional()
    .default("historical_metrics"),
  keywords: z.array(z.string().trim().min(1).max(80)).min(1).max(100),
  geo_target_constants: z
    .array(z.string().trim().min(1).max(64))
    .max(10)
    .optional(),
  language_constant: z.string().trim().min(1).max(64).optional(),
});

export const keywordsResearchRequestSchema = z.object({
  project_id: z.string().trim().min(1).max(120),
  keywords: z.array(z.string().trim().min(1).max(120)).min(1).max(20),
  location_code: z.number().int().positive().optional().default(2840),
  language_code: z.string().trim().min(2).max(12).optional().default("en"),
  result_limit: z
    .union([z.literal(150), z.literal(300), z.literal(500)])
    .optional()
    .default(150),
  mode: z
    .enum(["auto", "related", "suggestions", "ideas"])
    .optional()
    .default("auto"),
  location_name: z.string().trim().min(1).max(200).optional(),
  clickstream: z.boolean().optional().default(false),
  group_keywords: z.boolean().optional().default(false),
});

export const serpLiveRequestSchema = z.object({
  project_id: z.string().trim().min(1).max(120),
  keyword: z.string().trim().min(1).max(200),
  location_code: z.number().int().positive().optional().default(2840),
  language_code: z.string().trim().min(2).max(12).optional().default("en"),
  depth: z.number().int().min(10).max(100).optional().default(10),
  location_name: z.string().trim().min(1).max(200).optional(),
});

export const backlinksOverviewRequestSchema = z.object({
  target: z.string().trim().min(1).max(255),
  scope: researchScopeSchema,
});

export const backlinksRowsRequestSchema = z.object({
  target: z.string().trim().min(1).max(255),
  scope: researchScopeSchema,
  page: z.number().int().min(1).max(100).optional().default(1),
  page_size: z.number().int().min(1).max(100).optional().default(50),
  sort_field: z
    .enum(["firstSeen", "rank", "domainRank", "spamScore"])
    .optional()
    .default("domainRank"),
  sort_order: z.enum(["asc", "desc"]).optional().default("desc"),
  hide_spam: z.boolean().optional().default(true),
  mode: z
    .enum(["as_is", "one_per_domain"])
    .optional()
    .default("one_per_domain"),
});

export const referringDomainsRequestSchema = z.object({
  target: z.string().trim().min(1).max(255),
  scope: researchScopeSchema,
  page: z.number().int().min(1).max(100).optional().default(1),
  page_size: z.number().int().min(1).max(100).optional().default(50),
  sort_field: z
    .enum([
      "backlinks",
      "referringPages",
      "rank",
      "spamScore",
      "firstSeen",
      "brokenBacklinks",
    ])
    .optional()
    .default("backlinks"),
  sort_order: z.enum(["asc", "desc"]).optional().default("desc"),
  hide_spam: z.boolean().optional().default(true),
});

export const domainOverviewRequestSchema = z.object({
  project_id: z.string().trim().min(1).max(120),
  domain: z.string().trim().min(1).max(255),
  scope: researchScopeSchema,
  location_code: z.number().int().positive().optional().default(2840),
  language_code: z.string().trim().min(2).max(12).optional().default("en"),
});

export const domainPagedRequestSchema = z.object({
  project_id: z.string().trim().min(1).max(120),
  domain: z.string().trim().min(1).max(255),
  scope: researchScopeSchema,
  location_code: z.number().int().positive().optional().default(2840),
  language_code: z.string().trim().min(2).max(12).optional().default("en"),
  page: z.number().int().min(1).max(100).optional().default(1),
  page_size: z.number().int().min(1).max(100).optional().default(50),
  sort_order: z.enum(["asc", "desc"]).optional().default("desc"),
  search: z.string().trim().max(200).optional(),
});

export const localSeoSearchRequestSchema = z.object({
  project_id: z.string().trim().min(1).max(120),
  query: z.string().trim().min(1).max(200),
  location_name: z.string().trim().min(1).max(200),
  language_code: z.string().trim().min(2).max(12).optional().default("en"),
});

export const aiResponseRequestSchema = z.object({
  model_slug: z.enum(["chat_gpt", "claude", "gemini", "perplexity"]),
  model_name: z.string().trim().min(1).max(120),
  prompt: z.string().trim().min(1).max(2000),
  web_search: z.boolean().optional().default(true),
  max_output_tokens: z
    .number()
    .int()
    .min(256)
    .max(4096)
    .optional()
    .default(1024),
  web_search_country_code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "Must be a 2-letter ISO country code")
    .optional(),
  target_brands: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  target_domain: z.string().trim().max(255).optional(),
});
