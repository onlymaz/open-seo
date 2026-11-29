/**
 * Autonomous Blog Content Specialist.
 *
 * Discovers high-intent target keywords from competitor analysis or search performance,
 * drafts comprehensive, de-sloped, 1,200+ word technical articles using AI deliberation,
 * and packages them into production-ready semantic HTML with Schema.org markup.
 */
import { appendEvent, newId } from "./events";
import { blogPostInputSchema, parseJsonWithSchema } from "./json";
import { runAgenticBlogDrafter, type BlogDrafterResult } from "./ai-client";
import { siteNameFromUrl } from "./site-name";
import type {
  AgencyBillingContext,
  AgencyDeps,
  AgencyFinding,
  AgencyRun,
  AgencyTask,
  BlogPostEvidence,
} from "./types";

import { z } from "zod";
interface GenerateBlogPageOptions {
  title: string;
  metaDescription: string;
  canonicalUrl: string;
  h1: string;
  lede: string;
  bodyHtml: string;
  schemaJson: string;
  todayIso?: string;
  brandName?: string;
  siteOrigin?: string;
}

function resolveOriginFromUrl(rawUrl: string): {
  origin: string;
  brandName: string;
} {
  try {
    const parsed = new URL(rawUrl);
    return { origin: parsed.origin, brandName: siteNameFromUrl(rawUrl) };
  } catch {
    return { origin: "https://example.com", brandName: "SEO Tracker" };
  }
}

/**
 * Builds the complete, responsive HTML document matching the target site's structure.
 */
export function renderFullBlogHtml(opts: GenerateBlogPageOptions): string {
  const today = opts.todayIso || new Date().toISOString().slice(0, 10);
  const derived = resolveOriginFromUrl(opts.canonicalUrl);
  const siteOrigin = opts.siteOrigin || derived.origin;
  const brandName = opts.brandName || derived.brandName;
  const brandMark = brandName.charAt(0).toUpperCase() || "S";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${opts.title}</title>
<meta name="description" content="${opts.metaDescription}">
<link rel="canonical" href="${opts.canonicalUrl}">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">
<meta name="theme-color" content="#ffffff">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:site_name" content="${brandName}">
<meta property="og:locale" content="en_US">
<meta property="og:type" content="article">
<meta property="og:title" content="${opts.title}">
<meta property="og:description" content="${opts.metaDescription}">
<meta property="og:url" content="${opts.canonicalUrl}">
<meta property="og:image" content="${siteOrigin}/images/og-image.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${opts.title}">
<meta name="twitter:description" content="${opts.metaDescription}">
<meta name="twitter:image" content="${siteOrigin}/images/og-image.jpg">
<link rel="preload" href="/fonts/Geist-Variable.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/css/site.css">
<script src="/js/core.js" defer></script>
<script type="application/ld+json">
${opts.schemaJson}
</script>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header">
  <div class="container header-inner">
    <a class="brand" href="/"><span class="brand-mark" aria-hidden="true">${brandMark}</span><span>${brandName}</span></a>
    <nav class="nav" id="site-nav" aria-label="Main">
      <ul class="nav-list">
        <li><a href="/">Home</a></li>
        <li><a href="/blog/">Guides</a></li>
        <li><a href="/about">About</a></li>
              </ul>
    </nav>
  </div>
</header>
<main id="main">
<header class="page-header">
  <div class="container">
    <nav class="breadcrumb" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/blog/">Blog</a></li><li aria-current="page">${opts.h1}</li></ol></nav>
    <h1>${opts.h1}</h1>
    <p class="lede">${opts.lede}</p>
    <p class="updated">Published <time datetime="${today}">${today}</time></p>
  </div>
</header>
<div class="container doc-layout">
  <div class="prose">
    ${opts.bodyHtml}
  </div>
</div>
</main>
<footer class="site-footer">
  <div class="container">
    <div class="footer-grid">
      <div class="footer-brand">
        <a class="brand" href="/"><span class="brand-mark" aria-hidden="true">${brandMark}</span><span>${brandName}</span></a>
      </div>
      <div><h2>Pages</h2><ul><li><a href="/">Home</a></li><li><a href="/blog/">Guides</a></li><li><a href="/about">About</a></li></ul></div>
    </div>
    <div class="footer-bottom">
      <p>© ${today.slice(0, 4)} ${brandName}.</p>
    </div>
  </div>
</footer>
</body>
</html>`;
}

const keywordEvidenceSchema = z.object({
  focusKeyword: z.string().optional(),
  query: z.string().optional(),
});

function extractKeywordFromFinding(f: AgencyFinding): string | null {
  try {
    const evidence = keywordEvidenceSchema.parse(JSON.parse(f.evidenceJson));
    return evidence.focusKeyword ?? evidence.query ?? null;
  } catch {
    return null;
  }
}

function findTopOpportunityKeyword(findings: AgencyFinding[]): string | null {
  for (const f of findings) {
    if (f.kind === "competitor_gap" || f.kind === "striking_distance") {
      const kw = extractKeywordFromFinding(f);
      if (kw) return kw;
    }
  }
  return null;
}

/**
 * Executes the autonomous blog generation task.
 */
export async function runBlogPostTask(
  deps: AgencyDeps,
  run: AgencyRun,
  task: AgencyTask,
  _billing?: AgencyBillingContext,
): Promise<void> {
  const now = new Date().toISOString();
  const input = parseJsonWithSchema(task.inputJson, blogPostInputSchema);
  let focusKeyword = input?.keyword?.trim();

  // If no keyword was directly specified in input, extract top opportunity from findings
  if (!focusKeyword) {
    const findings = await deps.store.getFindings(run.id);
    focusKeyword = findTopOpportunityKeyword(findings) ?? undefined;
  }

  // No keyword given or found: write about the site itself.
  if (!focusKeyword) {
    focusKeyword = resolveOriginFromUrl(run.targetUrl).brandName;
  }

  await appendEvent(deps, {
    runId: run.id,
    taskId: task.id,
    type: "blog_generation_started",
    message: `Drafting comprehensive SEO blog post for target keyword: "${focusKeyword}"`,
    data: { focusKeyword, targetUrl: run.targetUrl },
  });

  const draft: BlogDrafterResult = await runAgenticBlogDrafter({
    targetUrl: run.targetUrl,
    focusKeyword,
    topic: input?.topic,
  });

  const cleanSlug = draft.slug
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  const { origin: publishedOrigin, brandName } = resolveOriginFromUrl(
    run.targetUrl,
  );
  const publishedUrl = `${publishedOrigin}/blog/${cleanSlug}`;
  const targetFile = `blog/${cleanSlug}.html`;

  const fullHtml = renderFullBlogHtml({
    title: draft.title,
    metaDescription: draft.metaDescription,
    canonicalUrl: publishedUrl,
    h1: draft.h1,
    lede: draft.lede,
    bodyHtml: draft.contentHtml,
    schemaJson: draft.schemaJson,
    siteOrigin: publishedOrigin,
    brandName,
  });

  const evidence: BlogPostEvidence = {
    source: "blog_generation",
    provider: draft.provider,
    targetKeyword: focusKeyword,
    slug: cleanSlug,
    title: draft.title,
    titleLength: draft.title.length,
    metaDescription: draft.metaDescription,
    metaDescriptionLength: draft.metaDescription.length,
    h1: draft.h1,
    lede: draft.lede,
    contentHtml: draft.contentHtml,
    wordCount: draft.wordCount,
    estimatedReadTimeMinutes: Math.max(1, Math.ceil(draft.wordCount / 200)),
    schemaJson: draft.schemaJson,
    publishedUrl,
    targetFile,
    fullHtml,
    collectedAt: now,
  };

  const finding: AgencyFinding = {
    id: newId("fin"),
    runId: run.id,
    taskId: task.id,
    kind: "blog_post_ready",
    severity: "info",
    title: `Blog Post Ready for Publishing: ${draft.title}`,
    detail: `Targeting keyword "${focusKeyword}". Generated ${draft.wordCount} words with semantic H2/H3s, Schema.org Article markup, and internal CTAs.`,
    evidenceJson: JSON.stringify(evidence),
    status: "proposed",
    qcNote: null,
    createdAt: now,
  };

  await deps.store.insertFindings([finding]);

  const output = {
    status: "completed",
    targetKeyword: focusKeyword,
    slug: cleanSlug,
    publishedUrl,
    targetFile,
    title: draft.title,
    wordCount: draft.wordCount,
    provider: draft.provider,
  };

  await deps.store.updateTask(task.id, {
    status: "completed",
    outputJson: JSON.stringify(output),
    finishedAt: now,
  });

  await appendEvent(deps, {
    runId: run.id,
    taskId: task.id,
    type: "blog_generation_completed",
    message: `Generated blog post "${draft.title}" (${draft.wordCount} words) ready for deployment to ${publishedUrl}`,
    data: output,
  });
}
