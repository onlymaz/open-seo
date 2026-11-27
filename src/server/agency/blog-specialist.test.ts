import { describe, expect, it } from "vitest";
import { renderFullBlogHtml, runBlogPostTask } from "./blog-specialist";
import { createHeuristicBlogDraft } from "./ai-client";
import { reviewFindings } from "./quality";
import { FakeAudit, MemoryStore } from "./agency-test-fixtures";
import type { AgencyDeps, AgencyRun, AgencyTask } from "./types";

describe("Blog Specialist", () => {
  it("renders full semantic HTML conforming to host design", () => {
    const html = renderFullBlogHtml({
      title: "Bypass Turnitin AI Free — 100% Undetectable",
      metaDescription:
        "Learn how to bypass Turnitin AI detection with 100% human-score rewrites. Free online humanizer tool with zero robotic phrasing.",
      canonicalUrl: "https://text-humanize.com/blog/bypass-turnitin-ai",
      h1: "How to Bypass Turnitin AI Detection in 2026",
      lede: "A practical guide to restructuring machine text into authentic prose.",
      bodyHtml: "<h2>Introduction</h2><p>Article body content here.</p>",
      schemaJson: '{"@context":"https://schema.org","@type":"BlogPosting"}',
    });

    expect(html).toContain("<!doctype html>");
    expect(html).toContain(
      "<title>Bypass Turnitin AI Free — 100% Undetectable</title>",
    );
    expect(html).toContain("Geist-Variable.woff2");
    expect(html).toContain("https://text-humanize.com/blog/bypass-turnitin-ai");
    expect(html).toContain('<script type="application/ld+json">');
    expect(html).toContain("Try it free");
  });

  it("creates heuristic blog draft within strict length and word count bounds", () => {
    const draft = createHeuristicBlogDraft({
      targetUrl: "https://text-humanize.com/",
      focusKeyword: "bypass gptzero ai detection",
    });

    expect(draft.title.length).toBeLessThanOrEqual(60);
    expect(draft.metaDescription.length).toBeGreaterThanOrEqual(120);
    expect(draft.metaDescription.length).toBeLessThanOrEqual(160);
    expect(draft.wordCount).toBeGreaterThanOrEqual(200);
    expect(draft.slug).toBe("bypass-gptzero-ai-detection");
    expect(draft.contentHtml).toContain("<h2>");
    expect(draft.faqList.length).toBeGreaterThanOrEqual(2);
  });

  it("executes blog_generation task and produces validated finding in quality review", async () => {
    const store = new MemoryStore();
    const deps: AgencyDeps = {
      store,
      audit: new FakeAudit(),
      now: () => new Date(),
    };

    const run: AgencyRun = {
      id: "run-test-blog",
      projectId: "proj-1",
      objective: "Search keyword and write blog post",
      targetUrl: "https://text-humanize.com/",
      status: "running",
      stage: "blog_generation",
      nextActionKind: "blog_generation",
      nextActionAt: new Date().toISOString(),
      summaryJson: null,
      lastErrorCode: null,
      lastErrorDetail: null,
      createdByUserId: "user-1",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      completedAt: null,
    };

    const task: AgencyTask = {
      id: "task-blog-1",
      runId: run.id,
      seq: 1,
      kind: "blog_generation",
      status: "pending",
      inputJson: JSON.stringify({
        targetUrl: "https://text-humanize.com/",
        keyword: "bypass turnitin ai detection free",
      }),
      outputJson: null,
      providerRef: null,
      attempt: 0,
      errorCode: null,
      startedAt: null,
      finishedAt: null,
      createdAt: new Date().toISOString(),
    };

    await store.createRunWithPlan({
      run,
      tasks: [task],
      event: {
        id: "ev-1",
        runId: run.id,
        taskId: task.id,
        type: "plan_created",
        message: "Planned",
        dataJson: null,
        createdAt: new Date().toISOString(),
      },
    });

    await runBlogPostTask(deps, run, task);

    const updatedTask = (await store.getTasks(run.id))[0];
    expect(updatedTask.status).toBe("completed");
    expect(updatedTask.outputJson).toContain(
      "bypass-turnitin-ai-detection-free",
    );

    const findings = await store.getFindings(run.id);
    expect(findings.length).toBe(1);
    const finding = findings[0];
    expect(finding.kind).toBe("blog_post_ready");

    const qualityResult = reviewFindings({
      findings,
      targetUrl: run.targetUrl,
      auditId: null,
      auditStatus: "completed",
    });

    expect(qualityResult.verdict).toBe("pass");
    expect(qualityResult.counts.validated).toBe(1);
    expect(qualityResult.counts.rejected).toBe(0);
  });
});
