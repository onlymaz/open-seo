#!/usr/bin/env node
/**
 * Run one full agency cycle against a real site on the local dev server and
 * print what happened: plan → crawl → quality review → director summary.
 * Optionally records a human decision at the end.
 *
 * Real MCP calls, real crawl, real database rows. Nothing is published or sent.
 *
 * Usage:
 *   node scripts/agency/run-agency-cycle.mjs <siteUrl> [maxPages] [approve|reject|none] [baseUrl]
 * Output: docs/agency/cycle-<host>.json
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createMcpClient } from "./mcp-client.mjs";

const [
  siteUrl,
  maxPagesArg = "50",
  decision = "none",
  base = "http://localhost:3001",
] = process.argv.slice(2);
if (!siteUrl) {
  console.error(
    "Usage: node scripts/agency/run-agency-cycle.mjs <siteUrl> [maxPages] [approve|reject|none]",
  );
  process.exit(2);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const client = createMcpClient(base);

async function mustCall(name, args) {
  const result = await client.callTool(name, args);
  if (result.isError) throw new Error(`${name}: ${result.text.slice(0, 400)}`);
  return result.structured;
}

async function main() {
  await client.initialize("agency-cycle-runner");
  const project = (await mustCall("list_projects", {})).projects?.[0];
  if (!project) throw new Error("no project; create one in the app first");

  console.log(`Project: ${project.name} (${project.id})`);
  console.log(`Target:  ${siteUrl}, up to ${maxPagesArg} pages\n`);

  let snap = await mustCall("agency_start_run", {
    projectId: project.id,
    objective: `Audit ${siteUrl} and report what hurts indexing or search appearance.`,
    url: siteUrl,
    maxPages: Number(maxPagesArg),
  });
  const runId = snap.run.id;
  console.log(`Run ${runId}: ${snap.run.status} / ${snap.run.stage}`);

  for (let tick = 1; tick <= 40; tick += 1) {
    if (["awaiting_approval", "completed", "failed"].includes(snap.run.status))
      break;
    if (snap.run.status === "awaiting_external") await sleep(10_000);
    snap = await mustCall("agency_tick_run", { projectId: project.id, runId });
    console.log(`  tick ${tick}: ${snap.run.status} / ${snap.run.stage}`);
  }

  const findings = snap.findings ?? [];
  console.log(`\nFindings: ${findings.length}`);
  for (const f of findings) {
    const ev = f.evidence ?? {};
    console.log(
      `  [${f.severity}] ${f.title} — ${f.status}, ${ev.count ?? "?"} page(s)${f.qcNote ? ` (${f.qcNote})` : ""}`,
    );
  }
  const summary = snap.run.summary ?? {};
  console.log(`\nVerdict: ${summary.verdict ?? "n/a"}`);
  for (const action of summary.recommendedNextActions ?? [])
    console.log(`  next: ${action}`);

  if (snap.run.status === "awaiting_approval" && decision !== "none") {
    snap = await mustCall("agency_decide_run", {
      projectId: project.id,
      runId,
      decision,
      ...(decision === "reject"
        ? { note: "Rejected from run-agency-cycle.mjs" }
        : {}),
    });
    console.log(`\nDecision recorded: ${snap.run.status} / ${snap.run.stage}`);
  }

  const host = new URL(siteUrl).host.replaceAll(".", "-");
  const outDir = join(process.cwd(), "docs/agency");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    join(outDir, `cycle-${host}.json`),
    `${JSON.stringify({ kind: "LIVE", generatedAt: new Date().toISOString(), siteUrl, snapshot: snap }, null, 2)}\n`,
  );
  if (snap.run.status === "failed") process.exitCode = 1;
}

main().catch((error) => {
  console.error(`FAILED: ${error.message}`);
  process.exitCode = 1;
});
