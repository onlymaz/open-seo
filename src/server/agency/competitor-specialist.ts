/* eslint-disable max-lines -- the competitor specialist: extraction, benchmarks and proposal in one step */
/**
 * Competitor & Intelligence Specialist.
 *
 * Checks a page's title, meta description, headings and structured data for a
 * focus keyword, and suggests a better title and meta description.
 */
import { appendEvent, newId } from "./events";
import { competitorAnalysisInputSchema, parseJsonWithSchema } from "./json";
import { runAgenticSeoStrategist } from "./ai-client.ts";
import { siteNameFromUrl } from "./site-name";
import type {
  AgencyBillingContext,
  AgencyDeps,
  AgencyFinding,
  AgencyRun,
  AgencyTask,
  CompetitorAnalysisEvidence,
  CompetitorBenchmark,
  CompetitorGap,
} from "./types";

interface AnalyzeCompetitorGapsParams {
  targetUrl: string;
  focusKeyword: string;
  fetchHtml?: (url: string) => Promise<string>;
}

type CompetitorAnalysisResult = CompetitorAnalysisEvidence;

function capitalizeWords(text: string): string {
  return text.trim().replace(/\b\w/g, (c) => c.toUpperCase());
}

function unescapeHtml(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, " ");
}

/** Extracts clean text from <title> tag. */
export function extractTitle(html: string): { title: string; length: number } {
  const match = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (!match) return { title: "", length: 0 };
  const raw = match[1].replace(/<[^>]+>/g, "").trim();
  const unescaped = unescapeHtml(raw);
  return { title: unescaped, length: unescaped.length };
}

/** Extracts clean content from <meta name="description"> tag. */
export function extractMetaDescription(html: string): {
  description: string;
  length: number;
} {
  const tagMatch =
    /<meta\b(?=[^>]*\bname\s*=\s*(["'])description\1)[^>]*\/?>/i.exec(html);
  if (!tagMatch) return { description: "", length: 0 };
  const contentMatch = /\bcontent\s*=\s*(["'])([\s\S]*?)\1/i.exec(tagMatch[0]);
  if (!contentMatch) return { description: "", length: 0 };
  const unescaped = unescapeHtml(contentMatch[2].trim());
  return { description: unescaped, length: unescaped.length };
}

/** Extracts text contents of all heading tags of a given level (e.g. h1, h2). */
export function extractHeadings(html: string, level: "h1" | "h2"): string[] {
  const regex = new RegExp(`<${level}\\b[^>]*>([\\s\\S]*?)<\\/${level}>`, "gi");
  const headings: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = regex.exec(html)) !== null) {
    const text = unescapeHtml(m[1].replace(/<[^>]+>/g, "").trim());
    if (text) headings.push(text);
  }
  return headings;
}

/** Checks for presence of application/ld+json schema scripts. */
export function checkJsonLdSchema(html: string): boolean {
  return /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/i.test(
    html,
  );
}

/** Formulates a title (at most 60 characters) that front-loads the keyword. */
export function formulateCompetitiveTitle(
  focusKeyword: string,
  siteName: string,
): string {
  const cap = capitalizeWords(focusKeyword.trim());
  const candidate = `${cap} | ${siteName}`;
  if (candidate.length <= 60) return candidate;
  return cap.length <= 60 ? cap : cap.slice(0, 57) + "…";
}

/** Formulates a plain meta description (at most 160 characters) with a call to action. */
export function formulateCompetitiveDescription(
  focusKeyword: string,
  siteName: string,
): string {
  const q = focusKeyword.trim().toLowerCase();
  const desc = `Looking for ${q}? See what ${siteName} offers, how it works and how to get started today.`;
  return desc.length <= 160 ? desc : desc.slice(0, 157) + "...";
}

/** Identifies concrete SEO gaps against competitors. */
export function identifyGaps(params: {
  title: string;
  titleLength: number;
  description: string;
  descriptionLength: number;
  h1Tags: string[];
  hasJsonLdSchema: boolean;
  focusKeyword: string;
}): CompetitorGap[] {
  const gaps: CompetitorGap[] = [];
  const {
    title,
    titleLength,
    description,
    descriptionLength,
    h1Tags,
    hasJsonLdSchema,
    focusKeyword,
  } = params;

  if (titleLength === 0) {
    gaps.push({
      type: "title_length",
      issue: "Missing <title> tag on target page.",
      recommendation:
        "Add an optimized Title tag between 40 and 60 characters containing the focus keyword.",
    });
  } else if (titleLength > 60) {
    gaps.push({
      type: "title_length",
      issue: `Title tag exceeds recommended maximum (${titleLength} characters vs 60 max) and will be truncated with ellipsis in Google SERPs.`,
      recommendation: `Shorten Title tag to <= 60 characters while front-loading the target keyword "${focusKeyword}".`,
    });
  } else if (titleLength < 35) {
    gaps.push({
      type: "title_length",
      issue: `Title tag is too short (${titleLength} characters), underutilizing SERP pixel width.`,
      recommendation:
        "Expand Title tag to 40–60 characters to include CTR search modifiers and branding.",
    });
  }

  const titleHasKeyword = title
    .toLowerCase()
    .includes(focusKeyword.toLowerCase());
  if (titleLength > 0 && !titleHasKeyword) {
    gaps.push({
      type: "title_modifiers",
      issue: `Title tag does not contain target keyword "${focusKeyword}".`,
      recommendation: `Put "${focusKeyword}" near the start of the title.`,
    });
  }

  if (descriptionLength === 0) {
    gaps.push({
      type: "description_length",
      issue: "Missing meta description tag.",
      recommendation:
        "Add a compelling meta description between 120 and 160 characters with a clear Call-to-Action.",
    });
  } else if (descriptionLength > 160) {
    gaps.push({
      type: "description_length",
      issue: `Meta description exceeds optimal length (${descriptionLength} characters vs 160 max) and will be cut off on search results.`,
      recommendation:
        "Tighten meta description to 120–160 characters so the full message is visible.",
    });
  } else if (descriptionLength < 100) {
    gaps.push({
      type: "description_length",
      issue: `Meta description is too brief (${descriptionLength} characters), leaving valuable snippet real estate unused.`,
      recommendation:
        "Expand meta description to 120–160 characters with clear benefits and a strong Call-to-Action.",
    });
  }

  const hasCta =
    /\b(try|get|start|book|call|contact|shop|buy|order|discover|explore|learn|check|see|find|use|sign up|now|today)\b/i.test(
      description,
    );
  if (descriptionLength > 0 && !hasCta) {
    gaps.push({
      type: "description_cta",
      issue: "Meta description lacks a clear, persuasive Call-to-Action (CTA).",
      recommendation:
        "End with a short action, such as 'Book today' or 'See prices', so searchers know what to do next.",
    });
  }

  if (!hasJsonLdSchema) {
    gaps.push({
      type: "missing_schema",
      issue: "Target page lacks JSON-LD structured data (application/ld+json).",
      recommendation:
        "Add JSON-LD structured data that fits the page (for example Organization, LocalBusiness or Product) so Google understands it.",
    });
  }

  if (h1Tags.length === 0) {
    gaps.push({
      type: "heading_structure",
      issue: "Target page lacks an <h1> heading tag.",
      recommendation: `Add a primary <h1> heading featuring "${focusKeyword}".`,
    });
  } else if (h1Tags.length > 1) {
    gaps.push({
      type: "heading_structure",
      issue: `Target page has multiple <h1> headings (${h1Tags.length}), which dilutes keyword relevance.`,
      recommendation:
        "Maintain a single primary <h1> heading and convert secondary headers to <h2>.",
    });
  }

  return gaps;
}

async function defaultFetchHtml(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (compatible; OpenSEO-Bot/1.0; +https://openseo.dev)",
    },
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${response.status}`);
  }
  return response.text();
}

/** Analyzes competitor gaps for a target URL and focus keyword. */
export async function analyzeCompetitorGaps(
  params: AnalyzeCompetitorGapsParams,
): Promise<CompetitorAnalysisResult> {
  const fetcher = params.fetchHtml ?? defaultFetchHtml;
  const html = await fetcher(params.targetUrl);

  const { title, length: titleLength } = extractTitle(html);
  const { description, length: descriptionLength } =
    extractMetaDescription(html);
  const h1Tags = extractHeadings(html, "h1");
  const h2Tags = extractHeadings(html, "h2");
  const hasJsonLdSchema = checkJsonLdSchema(html);
  const siteName = siteNameFromUrl(params.targetUrl);
  // No keyword given: use what the page itself is about.
  const focusKeyword =
    params.focusKeyword.trim() || h1Tags[0] || title || siteName;
  // There is no live search-results source here, so no competitor list is
  // shown rather than an invented one.
  const competitorComparisons: CompetitorBenchmark[] = [];

  const identifiedGaps = identifyGaps({
    title,
    titleLength,
    description,
    descriptionLength,
    h1Tags,
    hasJsonLdSchema,
    focusKeyword,
  });

  const aiDeliberation = await runAgenticSeoStrategist({
    targetUrl: params.targetUrl,
    focusKeyword,
    currentTitle: title,
    currentDescription: description,
    h1Tags,
    competitors: competitorComparisons,
  });

  const proposedTitle =
    aiDeliberation.chosenTitle ||
    formulateCompetitiveTitle(focusKeyword, siteName);
  const proposedDescription =
    aiDeliberation.chosenDescription ||
    formulateCompetitiveDescription(focusKeyword, siteName);

  return {
    source: "competitor_analysis",
    targetUrl: params.targetUrl,
    page: params.targetUrl,
    focusKeyword,
    query: focusKeyword,
    currentTitle: title,
    currentTitleLength: titleLength,
    suggestedTitle: proposedTitle,
    proposedTitle,
    currentDescription: description,
    currentDescriptionLength: descriptionLength,
    suggestedDescription: proposedDescription,
    proposedDescription,
    h1Tags,
    h2Tags,
    hasJsonLdSchema,
    competitors: competitorComparisons,
    competitorComparisons,
    identifiedGaps,
    agentDeliberation: aiDeliberation,
    collectedAt: new Date().toISOString(),
  };
}

/** Executes the `competitor_analysis` task within an agency mission run. */
export async function runCompetitorAnalysisTask(
  deps: AgencyDeps,
  input: {
    run: AgencyRun;
    task: AgencyTask;
    billing: AgencyBillingContext;
  },
): Promise<void> {
  const { run, task } = input;
  const now = deps.now();

  const parsedInput = parseJsonWithSchema(
    task.inputJson,
    competitorAnalysisInputSchema,
  );
  const focusKeyword =
    parsedInput?.focusKeyword || extractKeywordFromObjective(run.objective);

  await deps.store.updateTask(task.id, {
    status: "running",
    attempt: task.attempt + 1,
    startedAt: now.toISOString(),
    errorCode: null,
  });

  try {
    const analysis = await analyzeCompetitorGaps({
      targetUrl: run.targetUrl,
      focusKeyword,
    });
    const severity =
      analysis.identifiedGaps.length >= 2 ? "critical" : "warning";

    const finding: AgencyFinding = {
      id: newId("finding"),
      runId: run.id,
      taskId: task.id,
      kind: "competitor_gap",
      severity,
      title: `Title and description check: ${analysis.focusKeyword}`,
      detail: `Found ${analysis.identifiedGaps.length} thing(s) to improve on the page and suggested a new title and meta description.`,
      evidenceJson: JSON.stringify(analysis),
      status: "proposed",
      qcNote: null,
      createdAt: now.toISOString(),
    };

    await deps.store.insertFindings([finding]);

    if (analysis.agentDeliberation) {
      await appendEvent(deps, {
        runId: run.id,
        taskId: task.id,
        type: "agent_deliberation_completed",
        message: `Suggested ${analysis.agentDeliberation.angles.length} title options (${analysis.agentDeliberation.provider === "heuristic" ? "built-in rules" : "AI"}).`,
        data: analysis.agentDeliberation,
      });
    }

    const output = {
      targetUrl: analysis.targetUrl,
      focusKeyword: analysis.focusKeyword,
      gapsCount: analysis.identifiedGaps.length,
      proposedTitle: analysis.proposedTitle,
      proposedDescription: analysis.proposedDescription,
      collectedAt: now.toISOString(),
    };

    await deps.store.updateTask(task.id, {
      status: "completed",
      outputJson: JSON.stringify(output),
      finishedAt: now.toISOString(),
    });

    await appendEvent(deps, {
      runId: run.id,
      taskId: task.id,
      type: "competitor_analysis_completed",
      message: `Page check finished for "${analysis.focusKeyword}". ${analysis.identifiedGaps.length} thing(s) to improve.`,
      data: output,
    });

    await deps.store.updateRun(run.id, {
      status: "running",
      stage: "quality_review",
      nextActionKind: "quality_review",
      nextActionAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });
  } catch (error) {
    const errorMsg =
      error instanceof Error
        ? error.message
        : "Failed to analyze competitor gaps";
    await deps.store.updateTask(task.id, {
      status: "failed",
      errorCode: "competitor_analysis_failed",
      outputJson: JSON.stringify({ error: errorMsg }),
      finishedAt: now.toISOString(),
    });

    await appendEvent(deps, {
      runId: run.id,
      taskId: task.id,
      type: "task_failed",
      message: `Competitor analysis task failed: ${errorMsg}`,
      data: { error: errorMsg },
    });

    await deps.store.updateRun(run.id, {
      status: "failed",
      lastErrorCode: "competitor_analysis_failed",
      lastErrorDetail: errorMsg,
      updatedAt: now.toISOString(),
    });
  }
}

function extractKeywordFromObjective(objective: string): string {
  const quoted = /["']([^"']+)["']/.exec(objective);
  if (quoted) return quoted[1].trim();

  const forMatch = /(?:for|keyword|query|term|on)\s+([^;,.\n]+)/i.exec(
    objective,
  );
  if (forMatch) {
    let candidate = forMatch[1].trim();
    candidate = candidate.replace(/\s+(?:and|with|for)\s+.*$/i, "").trim();
    candidate = candidate.replace(/\s+queries\s*$/i, "").trim();
    // "…for https://site.com" names the site, not a search.
    if (candidate.length > 2 && !/^(https?:|www\b)/i.test(candidate))
      return candidate;
  }

  // Empty: the analysis then uses the page's own heading or title.
  return "";
}
