/**
 * Unit tests for Competitor & Intelligence Specialist.
 *
 * Tests HTML element extraction, gap detection rules, title/description optimization,
 * schema checks, and mission execution integration.
 */
import { describe, expect, it } from "vitest";
import {
  competitorGapEvidenceShape,
  parseJsonAs,
  runSummaryShape,
} from "./agency-test-schemas";
import { Clock, FakeAudit, MemoryStore } from "./agency-test-fixtures";
import {
  analyzeCompetitorGaps,
  checkJsonLdSchema,
  extractHeadings,
  extractMetaDescription,
  extractTitle,
  formulateCompetitiveDescription,
  formulateCompetitiveTitle,
  getCompetitorBenchmarks,
  identifyGaps,
} from "./competitor-specialist";
import { startRun } from "./director";
import { tickRun } from "./orchestrator";
import type { AgencyBillingContext, AgencyDeps } from "./types";

const BILLING: AgencyBillingContext = {
  organizationId: "org_comp_test",
  userId: "user_comp_test",
  userEmail: "comp@example.com",
  projectId: "proj_comp_test",
};

describe("Competitor Specialist — HTML Extraction Helpers", () => {
  it("extracts and unescapes title tag content", () => {
    const html = `<html><head><title>Text Humanizer &amp; AI Detector &lt;Tool&gt;</title></head></html>`;
    const { title, length } = extractTitle(html);

    expect(title).toBe("Text Humanizer & AI Detector <Tool>");
    expect(length).toBe(title.length);
  });

  it("returns empty string when title tag is missing", () => {
    const html = `<html><head><meta charset="utf-8"></head><body>No title</body></html>`;
    const { title, length } = extractTitle(html);

    expect(title).toBe("");
    expect(length).toBe(0);
  });

  it("extracts meta description with standard and reversed attribute order", () => {
    const htmlStandard = `<head><meta name="description" content="Convert AI text into human writing easily."></head>`;
    const resStandard = extractMetaDescription(htmlStandard);
    expect(resStandard.description).toBe(
      "Convert AI text into human writing easily.",
    );

    const htmlReversed = `<head><meta content="Reversed attributes description here." name="description"></head>`;
    const resReversed = extractMetaDescription(htmlReversed);
    expect(resReversed.description).toBe(
      "Reversed attributes description here.",
    );

    const htmlMissing = `<head><title>No desc</title></head>`;
    const resMissing = extractMetaDescription(htmlMissing);
    expect(resMissing.description).toBe("");
    expect(resMissing.length).toBe(0);
  });

  it("extracts h1 and h2 headings, removing inner markup and unescaping entities", () => {
    const html = `
      <body>
        <h1>Primary <span>Heading</span> &amp; Main Title</h1>
        <h2>Section 1: How It Works</h2>
        <h2>Section 2: Benefits &amp; Features</h2>
      </body>
    `;

    const h1s = extractHeadings(html, "h1");
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toBe("Primary Heading & Main Title");

    const h2s = extractHeadings(html, "h2");
    expect(h2s).toHaveLength(2);
    expect(h2s[0]).toBe("Section 1: How It Works");
    expect(h2s[1]).toBe("Section 2: Benefits & Features");
  });

  it("checks for presence of JSON-LD schema", () => {
    const htmlWithSchema = `
      <head>
        <script type="application/ld+json">
          { "@context": "https://schema.org", "@type": "SoftwareApplication" }
        </script>
      </head>
    `;
    expect(checkJsonLdSchema(htmlWithSchema)).toBe(true);

    const htmlWithoutSchema = `
      <head>
        <script src="/bundle.js"></script>
      </head>
    `;
    expect(checkJsonLdSchema(htmlWithoutSchema)).toBe(false);
  });
});

describe("Competitor Specialist — Title & Meta Description Formulation", () => {
  it("formulates a high-CTR title strictly within 40–60 characters", () => {
    const keywords = [
      "ai text humanizer",
      "bypass ai detection",
      "undetectable ai",
      "humanize ai text free",
    ];

    for (const kw of keywords) {
      const title = formulateCompetitiveTitle(kw, "Text Humanize");
      expect(title.length).toBeGreaterThanOrEqual(40);
      expect(title.length).toBeLessThanOrEqual(60);
      expect(title.toLowerCase()).toContain(kw.toLowerCase().split(" ")[0]);
    }
  });

  it("formulates a compelling meta description strictly within 120–160 characters", () => {
    const keywords = [
      "ai text humanizer",
      "bypass ai detection",
      "undetectable ai",
      "humanize ai text free",
    ];

    for (const kw of keywords) {
      const desc = formulateCompetitiveDescription(kw);
      expect(desc.length).toBeGreaterThanOrEqual(120);
      expect(desc.length).toBeLessThanOrEqual(160);
      expect(desc.toLowerCase()).toContain(kw.toLowerCase().split(" ")[0]);
      // Verify Call-to-Action prompt exists
      expect(desc.toLowerCase()).toMatch(/try|get|start|now/);
    }
  });
});

describe("Competitor Specialist — Gap Identification Rules", () => {
  it("detects title overflow truncation (>60 chars) and meta description truncation (>160 chars)", () => {
    const gaps = identifyGaps({
      title:
        "This is an excessively long title tag that will definitely get truncated by Google search results in SERPs",
      titleLength: 107,
      description:
        "This meta description is way too long and verbose, providing far too much background story without getting directly to the point, so Google search will truncate it with an annoying ellipsis and users will not see the call to action.",
      descriptionLength: 236,
      h1Tags: ["AI Text Humanizer"],
      hasJsonLdSchema: true,
      focusKeyword: "ai text humanizer",
    });

    const titleGap = gaps.find((g) => g.type === "title_length");
    expect(titleGap).toBeDefined();
    expect(titleGap?.issue).toContain("exceeds recommended maximum");

    const descGap = gaps.find((g) => g.type === "description_length");
    expect(descGap).toBeDefined();
    expect(descGap?.issue).toContain("exceeds optimal length");
  });

  it("detects missing schema markup and missing Call-to-Action in description", () => {
    const gaps = identifyGaps({
      title: "AI Text Humanizer — Free Online Tool | Text Humanize", // 53 chars
      titleLength: 53,
      description:
        "A standard text converter that processes text through automated algorithms without offering any next step.", // 107 chars, no CTA
      descriptionLength: 107,
      h1Tags: ["AI Text Humanizer"],
      hasJsonLdSchema: false,
      focusKeyword: "ai text humanizer",
    });

    const schemaGap = gaps.find((g) => g.type === "missing_schema");
    expect(schemaGap).toBeDefined();
    expect(schemaGap?.issue).toContain("JSON-LD");

    const ctaGap = gaps.find((g) => g.type === "description_cta");
    expect(ctaGap).toBeDefined();
    expect(ctaGap?.issue).toContain("Call-to-Action");
  });

  it("detects missing h1 heading and missing title keyword", () => {
    const gaps = identifyGaps({
      title: "Welcome to Our Platform Homepage",
      titleLength: 32,
      description:
        "Quickly convert your writing with high readability. Try it now!",
      descriptionLength: 64,
      h1Tags: [], // missing H1
      hasJsonLdSchema: true,
      focusKeyword: "ai text humanizer",
    });

    const headingGap = gaps.find((g) => g.type === "heading_structure");
    expect(headingGap).toBeDefined();
    expect(headingGap?.issue).toContain("lacks an <h1>");

    const modifierGap = gaps.find((g) => g.type === "title_modifiers");
    expect(modifierGap).toBeDefined();
  });
});

describe("Competitor Specialist — analyzeCompetitorGaps", () => {
  it("analyzes competitor gaps and produces complete structured evidence", async () => {
    const mockHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Text Humanizer Web App Tool</title>
        <meta name="description" content="Convert text with our tool.">
      </head>
      <body>
        <h1>Convert AI Text</h1>
        <h2>Bypass AI Detectors</h2>
      </body>
      </html>
    `;

    const result = await analyzeCompetitorGaps({
      targetUrl: "https://text-humanize.com/",
      focusKeyword: "ai text humanizer",
      fetchHtml: async () => mockHtml,
    });

    expect(result.source).toBe("competitor_analysis");
    expect(result.targetUrl).toBe("https://text-humanize.com/");
    expect(result.focusKeyword).toBe("ai text humanizer");
    expect(result.currentTitle).toBe("Text Humanizer Web App Tool");
    expect(result.currentTitleLength).toBe(27);
    expect(result.currentDescription).toBe("Convert text with our tool.");
    expect(result.h1Tags).toContain("Convert AI Text");
    expect(result.h2Tags).toContain("Bypass AI Detectors");
    expect(result.hasJsonLdSchema).toBe(false);

    // Benchmarks
    expect(result.competitorComparisons.length).toBeGreaterThanOrEqual(2);
    expect(result.competitorComparisons[0].domain).toBeDefined();
    expect(result.competitorComparisons[0].title).toBeDefined();

    // Gaps detected (short title, short desc, no CTA, missing schema)
    expect(result.identifiedGaps.length).toBeGreaterThanOrEqual(2);

    // Formulated recommendations adhere to length constraints
    expect(result.proposedTitle.length).toBeGreaterThanOrEqual(40);
    expect(result.proposedTitle.length).toBeLessThanOrEqual(60);

    expect(result.proposedDescription.length).toBeGreaterThanOrEqual(120);
    expect(result.proposedDescription.length).toBeLessThanOrEqual(160);
  });

  it("retrieves specialized benchmarks for AI writing keywords", () => {
    const benchmarks = getCompetitorBenchmarks("bypass ai detection");
    expect(benchmarks.length).toBe(3);
    expect(benchmarks.some((b) => b.domain === "undetectable.ai")).toBe(true);
    expect(benchmarks.some((b) => b.domain === "quillbot.com")).toBe(true);
  });
});

describe("Competitor Specialist — Orchestration Integration", () => {
  it("executes competitor_analysis task, creates finding, and advances to quality_review", async () => {
    const store = new MemoryStore();
    const audit = new FakeAudit();
    const clock = new Clock(new Date("2026-11-20T12:00:00.000Z"));
    const deps: AgencyDeps = { store, audit, now: clock.now };

    // Plan run with competitor_analysis as first task
    const started = await startRun(deps, {
      projectId: BILLING.projectId!,
      objective:
        "Analyze competitor ranking gaps for keyword ai text humanizer",
      targetUrl: "https://text-humanize.com/",
      actorUserId: "seo_lead",
      objectiveKind: "competitor_analysis",
    });

    expect(started.run.status).toBe("planning");
    expect(started.run.stage).toBe("competitor_analysis");

    const tasks = await store.getTasks(started.run.id);
    expect(tasks[0].kind).toBe("competitor_analysis");
    expect(tasks[1].kind).toBe("quality_review");
    expect(tasks[2].kind).toBe("director_review");

    // Tick 1: Executes competitor_analysis task
    const tick1 = await tickRun(deps, started.run.id);
    expect(tick1.advanced).toBe(true);
    expect(tick1.snapshot.run.status).toBe("running");
    expect(tick1.snapshot.run.stage).toBe("quality_review");

    const findings = await store.getFindings(started.run.id);
    expect(findings).toHaveLength(1);
    expect(findings[0].kind).toBe("competitor_gap");
    expect(findings[0].status).toBe("proposed");

    const evidence = parseJsonAs(
      competitorGapEvidenceShape,
      findings[0].evidenceJson,
    );
    expect(evidence.source).toBe("competitor_analysis");
    expect(evidence.proposedTitle.length).toBeGreaterThanOrEqual(40);
    expect(evidence.proposedTitle.length).toBeLessThanOrEqual(60);
    expect(evidence.proposedDescription.length).toBeGreaterThanOrEqual(120);
    expect(evidence.proposedDescription.length).toBeLessThanOrEqual(160);

    // Tick 2: Executes quality_review task
    const tick2 = await tickRun(deps, started.run.id);
    expect(tick2.advanced).toBe(true);
    expect(tick2.snapshot.run.stage).toBe("director_review");

    const validatedFindings = await store.getFindings(started.run.id);
    expect(validatedFindings[0].status).toBe("validated");
    expect(validatedFindings[0].qcNote).toContain(
      "Validated competitor gap recommendation",
    );

    // Tick 3: Executes director_review task and parks at awaiting_approval
    const tick3 = await tickRun(deps, started.run.id);
    expect(tick3.advanced).toBe(true);
    expect(tick3.snapshot.run.status).toBe("awaiting_approval");
    expect(tick3.snapshot.run.stage).toBe("human_approval");
    expect(tick3.snapshot.run.summaryJson).not.toBeNull();

    const summary = parseJsonAs(
      runSummaryShape,
      tick3.snapshot.run.summaryJson!,
    );
    expect(summary.counts.validated).toBe(1);
    expect(summary.topFindings).toHaveLength(1);
  });
});
