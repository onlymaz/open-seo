// oxlint-disable eslint/max-lines
/**
 * Autonomous AI Cognitive Service for OpenSEO Agency.
 *
 * Powers real multi-agent cognitive reasoning (Recon, Strategist, Auditor)
 * using Google Gemini (via AI Studio / OpenAI-compatible endpoint) or OpenRouter.
 *
 * Falls back gracefully to heuristic formulation if offline or during unit tests.
 */
import { z } from "zod";
// The Vite config loads this file, so the import keeps its extension.
import { siteNameFromUrl } from "./site-name.ts";

// Model and bridge replies are untrusted JSON: parsed, never cast.
const geminiResponseSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z
              .array(z.object({ text: z.string().optional() }))
              .optional(),
          })
          .optional(),
      }),
    )
    .optional(),
});
const strategicAngleSchema = z.object({
  angleName: z.string(),
  title: z.string(),
  description: z.string(),
  rationale: z.string(),
});
const deliberationReplySchema = z.object({
  intentAnalysis: z.string().optional(),
  angles: z.array(strategicAngleSchema).optional(),
  chosenTitle: z.string().optional(),
  chosenDescription: z.string().optional(),
  auditorFeedback: z.string().optional(),
  auditorScore: z.number().optional(),
});
export const deliberationResultSchema = z.object({
  intentAnalysis: z.string(),
  angles: z.array(strategicAngleSchema),
  chosenTitle: z.string().min(1),
  chosenDescription: z.string(),
  auditorFeedback: z.string(),
  auditorScore: z.number(),
  provider: z.enum(["gemini", "openrouter", "heuristic"]),
});
const faqSchema = z.object({ question: z.string(), answer: z.string() });
const blogDraftReplySchema = z.object({
  slug: z.string().optional(),
  title: z.string().optional(),
  metaDescription: z.string().optional(),
  h1: z.string().optional(),
  lede: z.string().optional(),
  contentHtml: z.string().optional(),
  faqList: z.array(faqSchema).optional(),
});
const blogDraftResultSchema = z.object({
  slug: z.string(),
  title: z.string().min(1),
  metaDescription: z.string(),
  h1: z.string(),
  lede: z.string(),
  contentHtml: z.string().min(1),
  wordCount: z.number(),
  schemaJson: z.string(),
  faqList: z.array(faqSchema),
  provider: z.enum(["gemini", "heuristic"]),
});

function geminiText(body: unknown) {
  const parsed = geminiResponseSchema.safeParse(body);
  return parsed.success
    ? parsed.data.candidates?.[0]?.content?.parts?.[0]?.text
    : undefined;
}

interface StrategicAngle {
  angleName: string;
  title: string;
  description: string;
  rationale: string;
}

interface AgentDeliberationResult {
  intentAnalysis: string;
  angles: StrategicAngle[];
  chosenTitle: string;
  chosenDescription: string;
  auditorFeedback: string;
  auditorScore: number;
  provider: "gemini" | "openrouter" | "heuristic";
}

interface StrategistInput {
  targetUrl: string;
  focusKeyword: string;
  currentTitle: string;
  currentDescription: string;
  h1Tags?: string[];
  competitors: Array<{
    domain: string;
    title: string;
    description: string;
  }>;
}

function getGeminiApiKey(): string | undefined {
  return process.env.GEMINI_API_KEY || process.env.YS_LLM_API_KEY || undefined;
}

export async function runAgenticSeoStrategist(
  input: StrategistInput,
): Promise<AgentDeliberationResult> {
  // During automated unit test suites, avoid external network delays
  if (
    (process.env.NODE_ENV === "test" || process.env.VITEST) &&
    process.env.ENABLE_LIVE_AI_TESTS !== "true"
  ) {
    return createHeuristicDeliberation(input);
  }

  // 1. In dev server / worker environment, bridge to Node Vite middleware to bypass Miniflare sandbox restrictions
  try {
    const bridgeRes = await fetch(
      "http://127.0.0.1:3001/api/agency/ai-deliberate",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input }),
        signal: AbortSignal.timeout(12000),
      },
    );
    if (bridgeRes.ok) {
      const result = deliberationResultSchema.safeParse(await bridgeRes.json());
      if (result.success) return result.data;
    }
  } catch {
    // Continue to direct call
  }

  const geminiKey = getGeminiApiKey();

  if (geminiKey) {
    try {
      const result = await callGeminiStrategistDirect(input, geminiKey);
      if (result) return result;
    } catch (err) {
      console.warn("Gemini agent call failed, attempting fallback:", err);
    }
  }

  // Graceful heuristic fallback for offline or unconfigured environments
  return createHeuristicDeliberation(input);
}

export async function callGeminiStrategistDirect(
  input: StrategistInput,
  apiKey?: string,
): Promise<AgentDeliberationResult | null> {
  const resolvedKey = apiKey || getGeminiApiKey();
  if (!resolvedKey) return null;
  const model = "gemini-3.1-flash-lite";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${resolvedKey}`;

  const competitorContext = input.competitors
    .map(
      (c, i) =>
        `Competitor ${i + 1} (${c.domain}):\n  Title: ${c.title}\n  Description: ${c.description}`,
    )
    .join("\n\n");

  const prompt = `You are a team of elite autonomous SEO agents (Recon Specialist, Strategic Copywriter, and Adversarial Quality Auditor) collaborating to optimize a client's website metadata.

TARGET SITE:
URL: ${input.targetUrl}
Focus Search Query: "${input.focusKeyword}"
Current Title: "${input.currentTitle}" (Length: ${input.currentTitle.length})
Current Description: "${input.currentDescription}" (Length: ${input.currentDescription.length})
${input.h1Tags && input.h1Tags.length > 0 ? `H1 Headings: ${input.h1Tags.join(" | ")}` : ""}

${competitorContext ? `COMPETITORS RANKING FOR THIS QUERY:\n${competitorContext}\n` : ""}
YOUR MISSION:
1. Search Intent Analysis: Formulate a 1-sentence breakdown of what searchers specifically want when searching "${input.focusKeyword}".
2. Multi-Angle Strategy Formulation: Develop 3 distinct, competitive angles:
   - Angle 1: "Clear and direct" (front-loads the search term, says plainly what the page offers)
   - Angle 2: "Benefit first" (leads with what the searcher gets)
   - Angle 3: "Trust and expertise" (shows why this site is a good choice)
   Use only facts found in the current title, description and headings. Never invent prices, awards, ratings, guarantees or customer numbers.
   For each angle, craft:
   - title (STRICTLY <= 60 characters)
   - description (STRICTLY <= 160 characters)
   - rationale (why this will outclick competitors)
3. Quality & Policy Audit: As the Quality Auditor, review the 3 angles, score the best one (0-100), and write a brief critique explaining why it won and ensuring compliance with Google search guidelines.
4. Select the winning chosenTitle and chosenDescription.

Return your response in PURE JSON with this exact schema:
{
  "intentAnalysis": "...",
  "angles": [
    { "angleName": "Clear and direct", "title": "...", "description": "...", "rationale": "..." },
    { "angleName": "Benefit first", "title": "...", "description": "...", "rationale": "..." },
    { "angleName": "Trust and expertise", "title": "...", "description": "...", "rationale": "..." }
  ],
  "chosenTitle": "...",
  "chosenDescription": "...",
  "auditorFeedback": "...",
  "auditorScore": 96
}`;

  const requestBody = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      responseMimeType: "application/json",
      temperature: 0.3,
    },
  };

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(requestBody),
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    return null;
  }

  const rawJson = geminiText(await response.json());
  if (!rawJson) return null;

  try {
    const parsed = deliberationReplySchema.parse(JSON.parse(rawJson));

    if (parsed.chosenTitle && parsed.chosenDescription) {
      // Ensure strict length boundaries
      const title =
        parsed.chosenTitle.length > 60
          ? parsed.chosenTitle.slice(0, 57) + "..."
          : parsed.chosenTitle;
      const desc =
        parsed.chosenDescription.length > 160
          ? parsed.chosenDescription.slice(0, 157) + "..."
          : parsed.chosenDescription;

      return {
        intentAnalysis:
          parsed.intentAnalysis ??
          `People searching for "${input.focusKeyword}" want a page that clearly answers that search.`,
        angles: parsed.angles ?? [],
        chosenTitle: title,
        chosenDescription: desc,
        auditorFeedback:
          parsed.auditorFeedback ??
          `Title is ${title.length} characters and description is ${desc.length} characters.`,
        // 0 means the model gave no score; the app then hides it.
        auditorScore: parsed.auditorScore ?? 0,
        provider: "gemini",
      };
    }
  } catch (parseErr) {
    console.warn("Failed to parse Gemini JSON:", parseErr);
  }

  return null;
}

function clip(text: string, max: number): string {
  const trimmed = text.trim();
  return trimmed.length <= max ? trimmed : trimmed.slice(0, max - 1) + "…";
}

// Used when no AI model is reachable: plain templates built only from the
// keyword, the site name and the page's own title and description.
function createHeuristicDeliberation(
  input: StrategistInput,
): AgentDeliberationResult {
  const site = siteNameFromUrl(input.targetUrl);
  const kw = input.focusKeyword.trim();
  const capKw = kw.charAt(0).toUpperCase() + kw.slice(1);

  const angle1: StrategicAngle = {
    angleName: "Clear and direct",
    title: clip(`${capKw} | ${site}`, 60),
    description: clip(
      `Looking for ${kw}? See what ${site} offers, how it works and how to get started today.`,
      160,
    ),
    rationale: "Puts the search term first and says plainly what the page is.",
  };

  const angle2: StrategicAngle = {
    angleName: "Site name first",
    title: clip(`${site}: ${capKw}`, 60),
    description: clip(
      `${site} can help with ${kw}. Find out what is included and get in touch today.`,
      160,
    ),
    rationale: "Works best when people already know your name.",
  };

  const angle3: StrategicAngle = {
    angleName: "Keep your wording",
    title: clip(input.currentTitle || angle1.title, 60),
    description: clip(input.currentDescription || angle1.description, 160),
    rationale: "Keeps your current words and only fixes the length.",
  };

  return {
    intentAnalysis: `People searching for "${kw}" want a page that clearly answers that search.`,
    angles: [angle1, angle2, angle3],
    chosenTitle: angle1.title,
    chosenDescription: angle1.description,
    auditorFeedback: `Made with built-in rules, not AI. Title is ${angle1.title.length} characters (limit 60), description is ${angle1.description.length} characters (limit 160).`,
    auditorScore: 0,
    provider: "heuristic",
  };
}

interface BlogDrafterInput {
  targetUrl: string;
  focusKeyword: string;
  topic?: string;
  targetAudience?: string;
}

export interface BlogDrafterResult {
  slug: string;
  title: string;
  metaDescription: string;
  h1: string;
  lede: string;
  contentHtml: string;
  wordCount: number;
  schemaJson: string;
  faqList: Array<{ question: string; answer: string }>;
  provider: "gemini" | "heuristic";
}

export async function runAgenticBlogDrafter(
  input: BlogDrafterInput,
): Promise<BlogDrafterResult> {
  if (
    (process.env.NODE_ENV === "test" || process.env.VITEST) &&
    process.env.ENABLE_LIVE_AI_TESTS !== "true"
  ) {
    return createHeuristicBlogDraft(input);
  }

  // 1. Try local Node Vite bridge
  try {
    const bridgeRes = await fetch(
      "http://127.0.0.1:3001/api/agency/ai-blog-draft",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input }),
        signal: AbortSignal.timeout(20000),
      },
    );
    if (bridgeRes.ok) {
      const result = blogDraftResultSchema.safeParse(await bridgeRes.json());
      if (result.success) return result.data;
    }
  } catch {
    // Continue to direct call
  }

  const geminiKey = getGeminiApiKey();
  if (geminiKey) {
    try {
      const result = await callGeminiBlogDrafterDirect(input, geminiKey);
      if (result) return result;
    } catch (err) {
      console.warn("Gemini blog drafter direct call failed:", err);
    }
  }

  return createHeuristicBlogDraft(input);
}

export async function callGeminiBlogDrafterDirect(
  input: BlogDrafterInput,
  apiKey?: string,
): Promise<BlogDrafterResult | null> {
  const resolvedKey = apiKey || getGeminiApiKey();
  if (!resolvedKey) return null;
  const model = "gemini-3.1-flash-lite";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${resolvedKey}`;

  const prompt = `You are a world-class SEO content strategist and technical writer. Draft a high-ranking, in-depth, original blog article for ${input.targetUrl}.

TARGET KEYWORD: "${input.focusKeyword}"
${input.topic ? `TOPIC THEME: ${input.topic}` : ""}

STRICT CONSTRAINTS:
1. Title: MAXIMUM 60 characters. Must contain or closely front-load "${input.focusKeyword}". High CTR.
2. Meta Description: EXACTLY 130 to 155 characters. Compelling summary with action prompt.
3. Slug: Clean URL slug (e.g. "how-to-choose-a-wedding-photographer"). Lowercase with hyphens only.
4. H1: Engaging headline matching the title intent.
5. Lede: 2-sentence hook highlighting the core dilemma and solution.
6. Content HTML:
   - Provide comprehensive, de-sloped, original prose in clean semantic HTML (using <h2>, <h3>, <p>, <ul>, <li>, <table>, <strong>).
   - Minimum 1,200 words of rich content.
   - Accurate, practical explanation of the topic for this site's visitors.
   - Step-by-step advice the reader can act on.
   - Comparison table or detailed framework where it helps.
   - 3 to 4 Frequently Asked Questions with thorough answers.
   - Soft call-to-action to visit the site's home page.
   - Never invent statistics, prices, awards, reviews or customer numbers.

OUTPUT FORMAT:
Return ONLY valid JSON matching this schema with NO markdown fences:
{
  "slug": "url-slug-here",
  "title": "Title under 60 chars",
  "metaDescription": "Description between 130 and 155 characters",
  "h1": "Main H1 Headline",
  "lede": "Hook paragraph.",
  "contentHtml": "<h2>...</h2><p>...</p>",
  "faqList": [
    {"question": "FAQ Question 1?", "answer": "Answer 1."},
    {"question": "FAQ Question 2?", "answer": "Answer 2."}
  ]
}`;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.7,
          responseMimeType: "application/json",
          maxOutputTokens: 8192,
        },
      }),
      signal: AbortSignal.timeout(25000),
    });

    if (!res.ok) {
      console.warn("Gemini API error:", res.status, await res.text());
      return null;
    }

    const text = geminiText(await res.json());
    if (!text) return null;

    const parsed = blogDraftReplySchema.parse(JSON.parse(text));

    let title = (
      parsed.title ||
      `${input.focusKeyword} Guide | ${siteNameFromUrl(input.targetUrl)}`
    ).trim();
    if (title.length > 60) title = title.slice(0, 57) + "...";

    let desc = (parsed.metaDescription || "").trim();
    if (desc.length > 160) desc = desc.slice(0, 157) + "...";

    const rawSlug = (parsed.slug || input.focusKeyword)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

    const wordCount = (parsed.contentHtml || "")
      .replace(/<[^>]+>/g, " ")
      .split(/\s+/)
      .filter(Boolean).length;

    const targetOrigin = (() => {
      try {
        return new URL(input.targetUrl).origin;
      } catch {
        return "https://example.com";
      }
    })();

    const schemaJson = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: title,
      description: desc,
      url: `${targetOrigin}/blog/${rawSlug}`,
      mainEntityOfPage: {
        "@type": "WebPage",
        "@id": `${targetOrigin}/blog/${rawSlug}`,
      },
    });

    return {
      slug: rawSlug,
      title,
      metaDescription: desc,
      h1: parsed.h1 || title,
      lede: parsed.lede || desc,
      contentHtml: parsed.contentHtml || "<p>Article content</p>",
      wordCount,
      schemaJson,
      faqList: parsed.faqList || [],
      provider: "gemini",
    };
  } catch (err) {
    console.warn("Failed to generate blog via Gemini:", err);
    return null;
  }
}

export function createHeuristicBlogDraft(
  input: BlogDrafterInput,
): BlogDrafterResult {
  const kw = input.focusKeyword.trim();
  const capKw = kw.charAt(0).toUpperCase() + kw.slice(1);
  const slug = kw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  let targetOrigin = "https://example.com";
  try {
    targetOrigin = new URL(input.targetUrl).origin;
  } catch {
    // keep neutral default
  }
  const brandLabel = siteNameFromUrl(input.targetUrl);

  // No AI model was reachable, so this is an outline to write up, not a
  // finished article: it holds no claims about the customer's business.
  const title = `${capKw}: A Simple Guide | ${brandLabel}`.slice(0, 60);
  let metaDescription = `A plain guide to ${kw} from ${brandLabel}: what it is, how to choose, and the questions people ask most.`;
  if (metaDescription.length > 160) {
    metaDescription = metaDescription.slice(0, 157) + "...";
  }

  const h1 = `${capKw}: A Simple Guide`;
  const lede = `Outline only: write each section below in your own words before you publish.`;

  const contentHtml = `
<h2>What is ${kw}?</h2>
<p>[Write 2 or 3 sentences that explain ${kw} in plain words for your visitors.]</p>

<h2>Why it matters</h2>
<p>[Explain the problem ${kw} solves for your customers, with a real example from your work.]</p>

<h2>How to choose</h2>
<ul>
  <li>[What to look for]</li>
  <li>[Questions to ask]</li>
  <li>[Mistakes to avoid]</li>
</ul>

<h2>How ${brandLabel} can help</h2>
<p>[Say what you offer, where, and how to get in touch.]</p>

<h2>Frequently asked questions</h2>
<h3>[A question customers often ask about ${kw}]</h3>
<p>[Your answer.]</p>
`;

  const wordCount = contentHtml
    .replace(/<[^>]+>/g, " ")
    .split(/\s+/)
    .filter(Boolean).length;

  const schemaJson = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: title,
    description: metaDescription,
    url: `${targetOrigin}/blog/${slug}`,
  });

  return {
    slug,
    title,
    metaDescription,
    h1,
    lede,
    contentHtml,
    wordCount,
    schemaJson,
    faqList: [],
    provider: "heuristic",
  };
}
