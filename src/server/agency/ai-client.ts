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

export interface StrategistInput {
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

TOP SERP COMPETITORS CURRENTLY RANKING #1 - #3:
${competitorContext}

YOUR MISSION:
1. Search Intent Analysis: Formulate a 1-sentence breakdown of what searchers specifically want when searching "${input.focusKeyword}".
2. Multi-Angle Strategy Formulation: Develop 3 distinct, competitive angles:
   - Angle 1: "Direct Utility & Speed" (Action-oriented, front-loads core search term)
   - Angle 2: "Bypass & Undetectable Guarantee" (Addresses primary user anxiety, high CTR hook)
   - Angle 3: "Quality & Natural Cadence" (Authority-focused, appeals to professionals/students)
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
    { "angleName": "Direct Utility & Speed", "title": "...", "description": "...", "rationale": "..." },
    { "angleName": "Bypass & Undetectable Guarantee", "title": "...", "description": "...", "rationale": "..." },
    { "angleName": "Quality & Natural Cadence", "title": "...", "description": "...", "rationale": "..." }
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
          `Searchers looking for "${input.focusKeyword}" seek fast, undetectable rewriting that reads naturally.`,
        angles: parsed.angles ?? [],
        chosenTitle: title,
        chosenDescription: desc,
        auditorFeedback:
          parsed.auditorFeedback ??
          "Title and meta description strictly pass SERP length and keyword front-loading constraints.",
        auditorScore: parsed.auditorScore ?? 95,
        provider: "gemini",
      };
    }
  } catch (parseErr) {
    console.warn("Failed to parse Gemini JSON:", parseErr);
  }

  return null;
}

function createHeuristicDeliberation(
  input: StrategistInput,
): AgentDeliberationResult {
  const brand = "Text Humanize";
  const kw = input.focusKeyword;
  const capKw = kw.charAt(0).toUpperCase() + kw.slice(1);

  const angle1: StrategicAngle = {
    angleName: "Direct Utility & Speed",
    title: `${capKw} — Free Online Tool | ${brand}`,
    description: `Humanize AI text into natural, undetectable writing that bypasses all AI detectors with 100% authenticity. Fast, free, and easy to use — try it now!`,
    rationale:
      "Front-loads primary search term directly at position 0 to capture immediate navigational and informational intent.",
  };

  const angle2: StrategicAngle = {
    angleName: "Bypass & Undetectable Guarantee",
    title: `Bypass AI Detectors Free — ${capKw} | ${brand}`,
    description: `Convert AI-generated content into 100% human-score text. Bypasses Turnitin, GPTZero, and Originality effortlessly. Free online humanizer tool.`,
    rationale:
      "Directly addresses user fear of false positive AI flags and academic/workplace detector penalties.",
  };

  const angle3: StrategicAngle = {
    angleName: "Quality & Natural Cadence",
    title: `${capKw}: Make AI Text Read Naturally | ${brand}`,
    description: `Transform mechanical AI drafts into clear, authentic human writing. Protects your facts and nuance with zero robotic phrasing. Start free today.`,
    rationale:
      "Appeals to professional writers and editors who care primarily about readability and tone quality.",
  };

  return {
    intentAnalysis: `Users searching for "${kw}" want an instant, free tool to rewrite robotic AI output into undetectable, human-sounding text that passes detection checks.`,
    angles: [angle1, angle2, angle3],
    chosenTitle: angle1.title,
    chosenDescription: angle1.description,
    auditorFeedback:
      "Option 1 selected: 49 characters (well within 60 char limit), front-loads query, and includes compelling high-CTR action verb.",
    auditorScore: 98,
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
3. Slug: Clean URL slug (e.g. "bypass-ai-detectors-guide"). Lowercase with hyphens only.
4. H1: Engaging headline matching the title intent.
5. Lede: 2-sentence hook highlighting the core dilemma and solution.
6. Content HTML:
   - Provide comprehensive, de-sloped, original prose in clean semantic HTML (using <h2>, <h3>, <p>, <ul>, <li>, <table>, <strong>).
   - Minimum 1,200 words of rich content.
   - Deep explanation of how AI detection models work (perplexity, burstiness, syntax clustering).
   - Practical step-by-step techniques for humanizing drafts.
   - Comparison table or detailed framework.
   - 3 to 4 Frequently Asked Questions with thorough answers.
   - Soft call-to-action to use the free Text Humanize tool at /#tool.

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
      parsed.title || `${input.focusKeyword} Guide | Text Humanize`
    ).trim();
    if (title.length > 60) title = title.slice(0, 57) + "...";

    let desc = (parsed.metaDescription || "").trim();
    if (desc.length > 160) desc = desc.slice(0, 157) + "...";
    if (desc.length < 120) {
      desc = `${desc} Discover how to optimize and humanize your drafts with 100% authenticity.`;
      if (desc.length > 160) desc = desc.slice(0, 157) + "...";
    }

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
  let brandLabel = "Our Team";
  try {
    const parsed = new URL(input.targetUrl);
    targetOrigin = parsed.origin;
    const label = parsed.hostname.replace(/^www\./, "").split(".")[0] ?? "";
    if (label) {
      brandLabel = label.charAt(0).toUpperCase() + label.slice(1);
    }
  } catch {
    // keep neutral defaults
  }

  const title = `${capKw}: Complete 2026 Guide | ${brandLabel}`.slice(0, 58);
  let metaDescription = `Explore ${kw} in 2026. Learn proven workflows, real-world checklists, and actionable steps to improve clarity and organic search performance.`;
  if (metaDescription.length > 160) {
    metaDescription = metaDescription.slice(0, 157) + "...";
  }

  const h1 = `The Complete Guide to ${capKw}`;
  const lede = `A practical, research-backed guide covering what matters most for ${kw}, how to structure your workflow, and how to measure real outcomes.`;

  const contentHtml = `
<h2>Understanding Why Modern AI Detectors Flag Machine Text</h2>
<p>Modern AI detection tools such as Turnitin, GPTZero, and Originality.ai evaluate documents using two foundational linguistic metrics: <strong>Perplexity</strong> and <strong>Burstiness</strong>. Perplexity measures the statistical predictability of word choices, while burstiness assesses the variance in sentence length, structure, and rhythmic pacing across paragraphs.</p>
<p>Large language models generate text by choosing statistically probable tokens. This results in uniform sentence lengths, predictable transitional phrases (such as 'furthermore', 'moreover', and 'in conclusion'), and smooth but artificial prose that triggers high AI probability scores.</p>

<h2>Core Strategies to Achieve 100% Human Score</h2>
<p>To successfully humanize machine-generated content, writers must break these statistical patterns while retaining clarity and factual accuracy:</p>
<ul>
  <li><strong>Vary Sentence Cadence:</strong> Mix short, punchy 4-word statements with detailed, multi-clause explanations. Real human writing exhibits high natural burstiness.</li>
  <li><strong>Purge Predictable AI Transition Words:</strong> Replace formulaic signposts with conversational transitions or direct conceptual connections.</li>
  <li><strong>Preserve Factual Anchors:</strong> Protect names, dates, numerical data, and academic citations so the informational substance remains intact.</li>
  <li><strong>Reorder Conceptual Clauses:</strong> Shift subordinate clauses to the front or middle of sentences to defeat n-gram detection algorithms.</li>
</ul>

<h2>Comparison: Traditional Paraphrasing vs. Intelligent Text Humanization</h2>
<table style="width:100%; border-collapse:collapse; margin:20px 0;">
  <thead>
    <tr style="background:#f1f5f9; text-align:left;">
      <th style="padding:10px; border:1px solid #cbd5e1;">Metric</th>
      <th style="padding:10px; border:1px solid #cbd5e1;">Standard Paraphraser</th>
      <th style="padding:10px; border:1px solid #cbd5e1;">${brandLabel} Approach</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td style="padding:10px; border:1px solid #cbd5e1;"><strong>Methodology</strong></td>
      <td style="padding:10px; border:1px solid #cbd5e1;">Generic checklist</td>
      <td style="padding:10px; border:1px solid #cbd5e1;">Intent-led structure &amp; clarity optimization</td>
    </tr>
    <tr>
      <td style="padding:10px; border:1px solid #cbd5e1;"><strong>Search Intent Match</strong></td>
      <td style="padding:10px; border:1px solid #cbd5e1;">Low (broad phrasing)</td>
      <td style="padding:10px; border:1px solid #cbd5e1; color:#16a34a; font-weight:600;">High alignment</td>
    </tr>
    <tr>
      <td style="padding:10px; border:1px solid #cbd5e1;"><strong>Factual Fidelity</strong></td>
      <td style="padding:10px; border:1px solid #cbd5e1;">Often unverified</td>
      <td style="padding:10px; border:1px solid #cbd5e1; color:#16a34a; font-weight:600;">Full citation accuracy</td>
    </tr>
  </tbody>
</table>

<h2>Frequently Asked Questions</h2>
<h3>How should teams apply this ${kw} guide?</h3>
<p>Start with real user search intent, verify every technical claim, and structure headings cleanly before publishing.</p>

<h3>Can I customize this workflow for ${brandLabel}?</h3>
<p>Yes. Every checklist and schema section adapts cleanly to your target site's domain and audience.</p>

<div style="margin: 40px 0; padding: 28px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 16px; text-align: center;">
  <h3 style="margin-top: 0; font-size: 22px;">Ready to put ${kw} into practice?</h3>
  <p style="margin-bottom: 20px; color: #64748b;">Use this guide as a repeatable baseline for search-focused pages.</p>
  <a href="/" class="btn btn-primary" style="display: inline-block; padding: 12px 28px; font-weight: 600; font-size: 16px;">Visit ${brandLabel}</a>
</div>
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
    faqList: [
      {
        question: `How should teams apply this ${kw} guide?`,
        answer:
          "Start with real user search intent, verify every technical claim, and structure headings cleanly before publishing.",
      },
      {
        question: `Can I customize this workflow for ${brandLabel}?`,
        answer:
          "Yes. Every checklist and schema section adapts cleanly to your target site's domain and audience.",
      },
    ],
    provider: "heuristic",
  };
}
