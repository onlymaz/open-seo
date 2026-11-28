#!/usr/bin/env node
/**
 * Live verification of the Phase 6 vertical slice.
 *
 * This drives the real MCP endpoint on the local dev server, which means a real
 * site audit crawls a real URL and real rows are written to the local D1
 * database. Nothing here is mocked. The target is https://example.com: one
 * small public page, so the crawl is quick and harmless.
 *
 * Output: docs/agency/step6-live-run.json (transcript + final snapshot).
 *
 * Usage: node scripts/agency/verify-slice-live.mjs [baseUrl] [targetUrl]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const BASE = process.argv[2] ?? "http://localhost:3001";
const TARGET = process.argv[3] ?? "https://example.com";
const ENDPOINT = `${BASE}/mcp`;
const root = process.cwd();
const outDir = join(root, "docs/agency");

let sessionId = null;
let rpcId = 0;

async function rpc(method, params) {
  const body = JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params });
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (sessionId) headers["mcp-session-id"] = sessionId;
  const res = await fetch(ENDPOINT, { method: "POST", headers, body });
  const sid = res.headers.get("mcp-session-id");
  if (sid) sessionId = sid;
  const text = await res.text();
  if (!res.ok)
    throw new Error(`HTTP ${res.status} on ${method}: ${text.slice(0, 400)}`);
  if ((res.headers.get("content-type") ?? "").includes("text/event-stream")) {
    for (const line of text.split("\n")) {
      if (!line.startsWith("data:")) continue;
      try {
        const parsed = JSON.parse(line.slice(5).trim());
        if (parsed.id === rpcId) return parsed;
      } catch {
        /* keep-alive or partial frame */
      }
    }
    throw new Error(`no JSON-RPC payload in SSE response to ${method}`);
  }
  return JSON.parse(text);
}

async function notify(method) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (sessionId) headers["mcp-session-id"] = sessionId;
  await fetch(ENDPOINT, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", method }),
  });
}

/** Call a tool and return its structured payload, or throw with the real error. */
async function callTool(name, args) {
  const response = await rpc("tools/call", { name, arguments: args });
  if (response.error) {
    throw new Error(
      `${name}: ${response.error.message ?? JSON.stringify(response.error)}`,
    );
  }
  const result = response.result ?? {};
  if (result.isError) {
    const text = (result.content ?? [])
      .map((part) => part.text ?? "")
      .join("\n");
    throw new Error(`${name} returned isError: ${text.slice(0, 400)}`);
  }
  return {
    structured: result.structuredContent ?? null,
    text: (result.content ?? []).map((part) => part.text ?? "").join("\n"),
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const startedAt = new Date().toISOString();
const transcript = [];

function log(step, detail) {
  const entry = { at: new Date().toISOString(), step, ...detail };
  transcript.push(entry);
  const summarise =
    detail.note ?? detail.status ?? detail.tools ?? detail.projectId ?? "";
  console.log(`[${entry.at}] ${step} — ${String(summarise).slice(0, 160)}`);
}

async function main() {
  await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "agency-slice-verifier", version: "1" },
  });
  await notify("notifications/initialized");

  const listing = await rpc("tools/list", {});
  const tools = listing.result?.tools ?? [];
  const agencyTools = tools.filter((tool) => tool.name.startsWith("agency_"));
  log("tools_list", {
    tools: `${tools.length} tools, ${agencyTools.length} agency tools`,
    agencyToolNames: agencyTools.map((tool) => tool.name),
  });
  if (agencyTools.length !== 5) {
    throw new Error(
      `expected 5 agency tools, found ${agencyTools.length}: ${agencyTools
        .map((t) => t.name)
        .join(", ")}`,
    );
  }

  const projects = await callTool("list_projects", {});
  const project = projects.structured?.projects?.[0];
  if (!project) throw new Error("no project to run against; create one first");
  log("project_selected", { projectId: `${project.id} (${project.name})` });

  // 1. Director receives a website and an objective.
  const started = await callTool("agency_start_run", {
    projectId: project.id,
    objective:
      "Audit the homepage and report anything that blocks indexing or hurts the page's search appearance.",
    url: TARGET,
    maxPages: 10,
  });
  const runId = started.structured?.run?.id;
  log("director_start_run", {
    runId,
    status: started.structured?.run?.status,
    note: started.text.split("\n")[0],
  });
  if (!runId) throw new Error("agency_start_run returned no run id");

  // 2. Advance the run. The audit is asynchronous, so tick until it settles.
  const MAX_TICKS = 24;
  let snapshot = started.structured;
  for (let tick = 1; tick <= MAX_TICKS; tick += 1) {
    const run = snapshot?.run;
    if (
      run?.status === "awaiting_approval" ||
      run?.status === "completed" ||
      run?.status === "failed"
    ) {
      break;
    }
    const advanced = await callTool("agency_tick_run", {
      projectId: project.id,
      runId,
    });
    snapshot = advanced.structured;
    log(`tick_${tick}`, {
      status: `${snapshot?.run?.status} / ${snapshot?.run?.stage}`,
      note: advanced.text.split("\n")[0],
    });
    if (snapshot?.run?.status === "awaiting_external") await sleep(15_000);
  }

  // 3. Read the stored outcome back independently of the tick that produced it.
  const readBack = await callTool("agency_get_run", {
    projectId: project.id,
    runId,
  });
  const final = readBack.structured;
  const findings = final?.findings ?? [];
  const validated = findings.filter((f) => f.status === "validated");
  const rejected = findings.filter((f) => f.status === "rejected");

  log("read_back", {
    status: `${final?.run?.status} / ${final?.run?.stage}`,
    note: `${findings.length} findings (${validated.length} validated, ${rejected.length} rejected)`,
  });

  const auditTask = (final?.tasks ?? []).find(
    (task) => task.kind === "site_audit",
  );
  const report = {
    kind: "LIVE — real MCP calls, real crawl, real database rows. No mocks.",
    generatedAt: new Date().toISOString(),
    startedAt,
    baseUrl: BASE,
    targetUrl: TARGET,
    projectId: project.id,
    runId,
    agencyToolCount: agencyTools.length,
    totalToolCount: tools.length,
    finalStatus: final?.run?.status ?? null,
    finalStage: final?.run?.stage ?? null,
    nextActionKind: final?.run?.nextActionKind ?? null,
    nextActionAt: final?.run?.nextActionAt ?? null,
    audit: auditTask
      ? {
          providerRef: auditTask.providerRef,
          status: auditTask.status,
          outcome: auditTask.outcome,
        }
      : null,
    taskKinds: (final?.tasks ?? []).map((task) => ({
      seq: task.seq,
      kind: task.kind,
      status: task.status,
    })),
    findingCounts: {
      total: findings.length,
      validated: validated.length,
      rejected: rejected.length,
    },
    findings: findings.map((finding) => ({
      severity: finding.severity,
      title: finding.title,
      status: finding.status,
      qcNote: finding.qcNote,
      evidence: finding.evidence,
    })),
    summary: final?.run?.summary ?? null,
    events: (final?.events ?? []).map((event) => ({
      type: event.type,
      message: event.message,
      createdAt: event.createdAt,
    })),
    transcript,
  };

  mkdirSync(outDir, { recursive: true });
  const outPath = join(outDir, "step6-live-run.json");
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`\nwrote ${outPath}`);
  console.log(
    `final: ${report.finalStatus} / ${report.finalStage}, ` +
      `${report.findingCounts.validated}/${report.findingCounts.total} findings validated`,
  );

  if (report.finalStatus === "failed") {
    const failed = final?.run;
    throw new Error(
      `run failed: ${failed?.lastErrorCode ?? "unknown"} — ${failed?.lastErrorDetail ?? ""}`,
    );
  }
  if (report.finalStatus !== "awaiting_approval") {
    throw new Error(
      `run did not reach awaiting_approval within ${MAX_TICKS} ticks (status: ${report.finalStatus})`,
    );
  }
}

main().catch((error) => {
  console.error(`\nFAILED: ${error.message}`);
  process.exitCode = 1;
});
