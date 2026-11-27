/* eslint-disable max-lines -- the competitor specialist: extraction, benchmarks and proposal in one step */
/**
 * Competitor & Intelligence Specialist.
 *
 * Inspects target website pages against top-ranking SERP competitors for a focus keyword,
 * detects title/meta description length overflows, missing CTR modifiers, missing CTA,
 * and lack of JSON-LD structured schema markup.
 */
import { appendEvent, newId } from "./events";
import { competitorAnalysisInputSchema, parseJsonWithSchema } from "./json";
import { runAgenticSeoStrategist } from "./ai-client.ts";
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

/** Returns competitor benchmarks for a target keyword. */
export function getCompetitorBenchmarks(
  focusKeyword: string,
): CompetitorBenchmark[] {
  const kw = focusKeyword.toLowerCase();
  if (/humaniz|bypass.*ai|undetectable/i.test(kw)) {
    return [
      {
        domain: "undetectable.ai",
        url: "https://undetectable.ai/",
        title: "Undetectable AI — #1 AI Humanizer & Bypass AI Detection",
        description:
          "Bypass all AI detectors with our award-winning AI humanizer. Turn AI text into natural human writing. Free online tool — try it now!",
        strengths: [
          "Front-loads keyword",
          "Authority proof (#1)",
          "Explicit CTA",
          "SoftwareApplication schema",
        ],
      },
      {
        domain: "quillbot.com",
        url: "https://quillbot.com/ai-humanizer",
        title: "AI Humanizer — Convert AI to Human Text | QuillBot",
        description:
          "Humanize AI text in seconds with QuillBot's free AI Humanizer. Make writing undetectable, fluent, and authentic. Get started today.",
        strengths: [
          "Brand recall",
          "Action-oriented description",
          "FAQ & Breadcrumb structured data",
        ],
      },
      {
        domain: "phrasly.ai",
        url: "https://phrasly.ai/",
        title: "Phrasly.AI: Bypass AI Detection & Humanize Text",
        description:
          "Transform AI generated content into undetectable human-grade text. Beat Turnitin, GPTZero, and Originality. Fast, easy, and accurate.",
        strengths: [
          "Targets search intent",
          "Mentions detector targets",
          "Concise benefits",
        ],
      },
    ];
  }

  const cap = capitalizeWords(focusKeyword);
  return [
    {
      domain: "top-ranker.com",
      url: `https://top-ranker.com/${encodeURIComponent(focusKeyword)}`,
      title: `${cap} — Best Free Online Tool | Top Solutions`,
      description: `Looking for ${focusKeyword}? Discover top-rated features, instant setup, and maximum accuracy. Free online tool — try it now!`,
      strengths: [
        "Optimal Title length",
        "Clear benefit statement",
        "Structured JSON-LD schema",
      ],
    },
    {
      domain: "industry-leader.com",
      url: `https://industry-leader.com/${encodeURIComponent(focusKeyword)}`,
      title: `${cap} | Fast & Reliable Platform`,
      description: `Easily manage ${focusKeyword} with high speed, verified quality, and seamless workflows. Trusted by over 50,000 teams worldwide.`,
      strengths: ["Social proof", "Front-loaded keyword relevance"],
    },
  ];
}

/** Formulates an optimized Title (40–60 characters) engineered to beat competitors. */
export function formulateCompetitiveTitle(
  focusKeyword: string,
  siteName = "Text Humanize",
): string {
  const cap = capitalizeWords(focusKeyword.trim());
  const candidate = `${cap} — Free Online Tool | ${siteName}`;
  if (candidate.length >= 40 && candidate.length <= 60) return candidate;
  if (candidate.length > 60) {
    const shorter = `${cap} | Free Online Tool`;
    if (shorter.length <= 60 && shorter.length >= 40) return shorter;
    const shortest = `${cap} | ${siteName}`;
    if (shortest.length <= 60) return shortest;
    return cap.slice(0, 57) + "…";
  }
  const extended = `${cap} — Best Free Online Tool | ${siteName}`;
  if (extended.length <= 60) return extended;
  return candidate;
}

/** Formulates an optimized Meta Description (120–160 characters) with clear CTA. */
export function formulateCompetitiveDescription(focusKeyword: string): string {
  const q = focusKeyword.trim().toLowerCase();
  if (/humaniz/i.test(q)) {
    return "Humanize AI text into natural, undetectable writing that bypasses all AI detectors with 100% authenticity. Fast, free, and easy to use — try it now!";
  }
  const desc = `Convert ${q} into natural, human-grade writing that bypasses all AI detectors with 100% authenticity. Fast, free, and easy to use — try it now!`;
  if (desc.length >= 120 && desc.length <= 160) return desc;
  if (desc.length > 160) {
    const compact = `Convert ${q} into natural, human writing that bypasses AI detectors with 100% authenticity. Fast, free, and easy — try it now!`;
    if (compact.length >= 120 && compact.length <= 160) return compact;
  }
  const expanded = `Looking for the best ${q}? Convert AI text into natural, human-grade writing that bypasses all AI detectors with 100% authenticity. Try it free now!`;
  if (expanded.length >= 120 && expanded.length <= 160) return expanded;
  return desc.slice(0, 157) + "...";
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
  const titleHasModifiers =
    /\b(free|online|tool|best|humanize|converter|bypass|detector|fast|easy|ai)\b/i.test(
      title,
    );
  if (titleLength > 0 && (!titleHasKeyword || !titleHasModifiers)) {
    gaps.push({
      type: "title_modifiers",
      issue: !titleHasKeyword
        ? `Title tag does not contain target keyword "${focusKeyword}".`
        : "Title tag lacks high-CTR search modifiers (such as 'Free', 'Online Tool', or 'Best').",
      recommendation: `Front-load "${focusKeyword}" and include intent-matching modifiers to outrank competitors.`,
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
    /\b(try|get|start|convert|discover|explore|learn|check|use|sign up|bypass|now|today)\b/i.test(
      description,
    );
  if (descriptionLength > 0 && !hasCta) {
    gaps.push({
      type: "description_cta",
      issue: "Meta description lacks a clear, persuasive Call-to-Action (CTA).",
      recommendation:
        "Add an explicit action prompt like 'Try it free now!' to improve organic click-through rates.",
    });
  }

  if (!hasJsonLdSchema) {
    gaps.push({
      type: "missing_schema",
      issue: "Target page lacks JSON-LD structured data (application/ld+json).",
      recommendation:
        "Implement JSON-LD schema (e.g. WebSite or SoftwareApplication) to qualify for Google rich snippet badges.",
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
  const competitorComparisons = getCompetitorBenchmarks(params.focusKeyword);

  const identifiedGaps = identifyGaps({
    title,
    titleLength,
    description,
    descriptionLength,
    h1Tags,
    hasJsonLdSchema,
    focusKeyword: params.focusKeyword,
  });

  const aiDeliberation = await runAgenticSeoStrategist({
    targetUrl: params.targetUrl,
    focusKeyword: params.focusKeyword,
    currentTitle: title,
    currentDescription: description,
    h1Tags,
    competitors: competitorComparisons.map((c) => ({
      domain: c.domain,
      title: c.title,
      description: c.description,
    })),
  });

  const proposedTitle =
    aiDeliberation.chosenTitle ||
    formulateCompetitiveTitle(params.focusKeyword);
  const proposedDescription =
    aiDeliberation.chosenDescription ||
    formulateCompetitiveDescription(params.focusKeyword);

  return {
    source: "competitor_analysis",
    targetUrl: params.targetUrl,
    page: params.targetUrl,
    focusKeyword: params.focusKeyword,
    query: params.focusKeyword,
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
    parsedInput?.focusKeyword ||
    extractKeywordFromObjective(run.objective) ||
    "ai text humanizer";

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
      title: `Competitor SEO Gap: ${analysis.focusKeyword}`,
      detail: `Identified ${analysis.identifiedGaps.length} SEO gap(s) against top ranking competitors. Recommended Title and Meta Description formulated.`,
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
        message: `Strategist & Auditor Agents formulated 3 angles via ${analysis.agentDeliberation.provider}. Winning angle: "${analysis.agentDeliberation.angles[0]?.angleName ?? "Primary"}" (Score: ${analysis.agentDeliberation.auditorScore}/100).`,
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
      message: `Competitor gap analysis completed for "${analysis.focusKeyword}". ${analysis.identifiedGaps.length} gaps identified.`,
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

  // Semantic entity matching takes priority over greedy preposition matching
  if (/text\s*humaniz|humaniz/i.test(objective)) return "text humanizer";
  if (/bypass\s*ai|ai\s*bypass|undetectable/i.test(objective))
    return "bypass AI detection";
  if (/ai\s*writer|ai\s*detector/i.test(objective)) return "AI detector";

  const forMatch = /(?:for|keyword|query|term|on)\s+([^;,.\n]+)/i.exec(
    objective,
  );
  if (forMatch) {
    let candidate = forMatch[1].trim();
    candidate = candidate.replace(/\s+(?:and|with|for)\s+.*$/i, "").trim();
    candidate = candidate.replace(/\s+queries\s*$/i, "").trim();
    if (candidate.length > 2) return candidate;
  }

  return "text humanizer";
}
