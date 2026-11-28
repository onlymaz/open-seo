#!/usr/bin/env node
/**
 * Live verification of the human-decision step (agency_decide_run).
 *
 * Real MCP calls against the local dev server, real crawl, real D1 rows. No
 * mocks. Checks, in order:
 *   1. a run waiting for approval blocks a new run for the same site,
 *   2. approving it closes it and records the decision,
 *   3. deciding again is refused,
 *   4. a new run for the same site now starts and reaches awaiting_approval,
 *   5. rejecting without a note is refused; with a note it closes the run.
 *
 * Output: docs/agency/approval-live-run.json
 * Usage: node scripts/agency/verify-approval-live.mjs [baseUrl] [targetUrl]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createMcpClient } from "./mcp-client.mjs";

const BASE = process.argv[2] ?? "http://localhost:3001";
const TARGET = process.argv[3] ?? "https://example.com";
const OBJECTIVE =
  "Audit the homepage and report anything that blocks indexing or hurts the page's search appearance.";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const client = createMcpClient(BASE);
const checks = [];

function check(name, ok, detail) {
  checks.push({ name, ok, detail });
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`,
  );
}

async function mustCall(name, args) {
  const result = await client.callTool(name, args);
  if (result.isError)
    throw new Error(`${name} returned isError: ${result.text.slice(0, 400)}`);
  return result;
}

async function driveToApproval(projectId, runId, first) {
  let snapshot = first;
  for (let tick = 1; tick <= 24; tick += 1) {
    const status = snapshot?.run?.status;
    if (
      status === "awaiting_approval" ||
      status === "completed" ||
      status === "failed"
    )
      break;
    snapshot = (await mustCall("agency_tick_run", { projectId, runId }))
      .structured;
    if (snapshot?.run?.status === "awaiting_external") await sleep(15_000);
  }
  return snapshot;
}

async function main() {
  await client.initialize("agency-approval-verifier");
  const tools = (await client.rpc("tools/list", {})).result?.tools ?? [];
  check(
    "agency_decide_run is advertised",
    tools.some((tool) => tool.name === "agency_decide_run"),
    `${tools.length} tools`,
  );

  const project = (await mustCall("list_projects", {})).structured
    ?.projects?.[0];
  if (!project) throw new Error("no project to run against; create one first");
  const projectId = project.id;

  // Make sure a run for TARGET is waiting for approval (reuses an old one if any).
  const first = await mustCall("agency_start_run", {
    projectId,
    objective: OBJECTIVE,
    url: TARGET,
    maxPages: 10,
  });
  const waiting = await driveToApproval(
    projectId,
    first.structured.run.id,
    first.structured,
  );
  const waitingId = waiting.run.id;
  check(
    "a run reaches awaiting_approval",
    waiting.run.status === "awaiting_approval",
    waitingId,
  );

  // 1. While it waits, the same site cannot start a new run.
  const blocked = await mustCall("agency_start_run", {
    projectId,
    objective: OBJECTIVE,
    url: TARGET,
    maxPages: 10,
  });
  check(
    "waiting run blocks a new run for the same site",
    blocked.structured.run.id === waitingId,
    blocked.text.split("\n")[0],
  );

  // 2. Approve it.
  const approved = await mustCall("agency_decide_run", {
    projectId,
    runId: waitingId,
    decision: "approve",
  });
  const grant = approved.structured.events.find(
    (e) => e.type === "approval_granted",
  );
  check(
    "approval closes the run and records the decision",
    approved.structured.run.status === "completed" &&
      approved.structured.run.stage === "approved" &&
      Boolean(grant),
    `${approved.structured.run.status}/${approved.structured.run.stage}`,
  );

  // 3. Deciding again is refused.
  const again = await client.callTool("agency_decide_run", {
    projectId,
    runId: waitingId,
    decision: "approve",
  });
  check(
    "a second decision is refused",
    again.isError,
    again.text.split("\n")[0],
  );

  // 4. The site is free again: a new run starts and finishes.
  const fresh = await mustCall("agency_start_run", {
    projectId,
    objective: OBJECTIVE,
    url: TARGET,
    maxPages: 10,
  });
  const freshId = fresh.structured.run.id;
  check("a new run starts after the decision", freshId !== waitingId, freshId);
  const freshDone = await driveToApproval(projectId, freshId, fresh.structured);
  check(
    "the new run reaches awaiting_approval",
    freshDone.run.status === "awaiting_approval",
    `${freshDone.findings.length} findings`,
  );

  // 5. Reject: a note is required.
  const noNote = await client.callTool("agency_decide_run", {
    projectId,
    runId: freshId,
    decision: "reject",
  });
  check(
    "rejecting without a note is refused",
    noNote.isError,
    noNote.text.split("\n")[0],
  );
  const rejected = await mustCall("agency_decide_run", {
    projectId,
    runId: freshId,
    decision: "reject",
    note: "Verification run: findings not needed.",
  });
  check(
    "rejection with a note closes the run",
    rejected.structured.run.status === "completed" &&
      rejected.structured.run.stage === "rejected",
    `${rejected.structured.run.status}/${rejected.structured.run.stage}`,
  );

  const report = {
    kind: "LIVE — real MCP calls, real crawl, real database rows. No mocks.",
    generatedAt: new Date().toISOString(),
    baseUrl: BASE,
    targetUrl: TARGET,
    projectId,
    toolCount: tools.length,
    approvedRunId: waitingId,
    rejectedRunId: freshId,
    checks,
    approvedEvents: approved.structured.events.map(({ type, message }) => ({
      type,
      message,
    })),
    rejectedEvents: rejected.structured.events.map(({ type, message }) => ({
      type,
      message,
    })),
  };
  const outDir = join(process.cwd(), "docs/agency");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    join(outDir, "approval-live-run.json"),
    `${JSON.stringify(report, null, 2)}\n`,
  );

  const failed = checks.filter((c) => !c.ok);
  console.log(
    `\n${checks.length - failed.length}/${checks.length} checks passed`,
  );
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`\nFAILED: ${error.message}`);
  process.exitCode = 1;
});
