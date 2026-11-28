#!/usr/bin/env node
/**
 * Runtime probe for the OpenSEO MCP server.
 *
 * Registration is not execution: this script actually speaks MCP over HTTP
 * (initialize -> tools/list -> tools/call) against the local dev server and
 * records what each call really did.
 *
 * Usage: node scripts/agency/mcp-probe.mjs [baseUrl]
 * Output: docs/agency/mcp-runtime-probe.json
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const BASE = process.argv[2] ?? "http://localhost:3001";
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
  if (!res.ok) {
    return { ok: false, status: res.status, error: text.slice(0, 800) };
  }
  // Streamable HTTP may answer as SSE.
  if ((res.headers.get("content-type") ?? "").includes("text/event-stream")) {
    const dataLines = text
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim());
    for (const line of dataLines) {
      try {
        const parsed = JSON.parse(line);
        if (parsed.id === rpcId)
          return { ok: true, status: res.status, payload: parsed };
      } catch {
        /* ignore keep-alives */
      }
    }
    return {
      ok: false,
      status: res.status,
      error: `no JSON-RPC payload in SSE: ${text.slice(0, 400)}`,
    };
  }
  try {
    return { ok: true, status: res.status, payload: JSON.parse(text) };
  } catch {
    return { ok: false, status: res.status, error: text.slice(0, 400) };
  }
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

/** Collapse an MCP tool result into a verdict the matrix can consume. */
function judge(name, res) {
  if (!res.ok) {
    return {
      tool: name,
      verdict: "error",
      detail: `HTTP ${res.status}: ${res.error}`,
    };
  }
  const { payload } = res;
  if (payload.error) {
    const msg = payload.error.message ?? JSON.stringify(payload.error);
    const isAuth = /unauthor|forbidden|401|403|scope/i.test(msg);
    const isMissingKey =
      /DATAFORSEO_API_KEY|API key|apiKey|credential|not connected|connect/i.test(
        msg,
      );
    return {
      tool: name,
      verdict: isAuth
        ? "blocked-auth"
        : isMissingKey
          ? "blocked-credential"
          : "error",
      detail: msg.slice(0, 400),
    };
  }
  const result = payload.result ?? {};
  const content = Array.isArray(result.content) ? result.content : [];
  const text = content.map((c) => c.text ?? "").join("\n");
  if (result.isError) {
    const isMissingKey =
      /DATAFORSEO|API key|credential|not connected|connect/i.test(text);
    return {
      tool: name,
      verdict: isMissingKey ? "blocked-credential" : "tool-error",
      detail: text.slice(0, 400),
    };
  }
  return {
    tool: name,
    verdict: "executed",
    detail: text.slice(0, 300).replace(/\s+/g, " "),
    structured: Boolean(result.structuredContent),
    raw: JSON.stringify(result.structuredContent ?? text).slice(0, 4000),
  };
}

function extractProjectId(raw) {
  const m = raw.match(
    /"id"\s*:\s*"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"/i,
  );
  return m ? m[1] : null;
}

async function call(name, args) {
  const res = await rpc("tools/call", { name, arguments: args });
  return judge(name, res);
}

const main = async () => {
  const report = { endpoint: ENDPOINT, startedAt: new Date().toISOString() };

  const init = await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "openseo-audit-probe", version: "0.1.0" },
  });
  if (!init.ok) {
    report.fatal = `initialize failed: ${JSON.stringify(init).slice(0, 500)}`;
    mkdirSync(outDir, { recursive: true });
    writeFileSync(
      join(outDir, "mcp-runtime-probe.json"),
      JSON.stringify(report, null, 2),
    );
    console.log(JSON.stringify(report, null, 2));
    process.exit(1);
  }
  report.initialize = {
    protocolVersion: init.payload.result?.protocolVersion,
    serverInfo: init.payload.result?.serverInfo,
    capabilities: init.payload.result?.capabilities,
  };
  await notify("notifications/initialized");

  const list = await rpc("tools/list", {});
  const tools = list.payload?.result?.tools ?? [];
  report.toolsListed = tools.length;
  report.toolNames = tools.map((t) => t.name);
  report.toolsWithOutputSchema = tools.filter((t) => t.outputSchema).length;

  // --- Stage 1: local, credential-free paths -------------------------------
  const results = [];
  const listed = await call("list_projects", {});
  results.push(listed);

  const existing = listed.raw ? extractProjectId(listed.raw) : null;
  let projectId = existing;
  if (!projectId) {
    const created = await call("create_project", {
      name: "Agency Probe",
      domain: "text-humanize.com",
    });
    results.push(created);
    projectId = created.raw ? extractProjectId(created.raw) : null;
  }
  report.projectId = projectId;
  report.projectReused = Boolean(existing);

  // --- Stage 2: credential-dependent paths ---------------------------------
  const withProject = (extra) => ({ projectId, ...extra });
  const calls = [
    ["get_project_context", withProject({})],
    ["list_saved_keywords", withProject({})],
    ["get_domain_overview", withProject({ domain: "text-humanize.com" })],
    [
      "get_serp_results",
      withProject({ queries: [{ keyword: "humanize ai text" }] }),
    ],
    [
      "research_keywords",
      withProject({ seeds: [{ seed: "humanize ai text" }] }),
    ],
    ["get_backlinks_overview", withProject({ target: "text-humanize.com" })],
    ["get_audit_status", withProject({})],
    ["run_site_audit", withProject({ url: "https://text-humanize.com" })],
    ["get_audit_status", withProject({})],
    ["get_search_console_performance", withProject({})],
    ["get_google_analytics_organic_overview", withProject({})],
    [
      "submit_indexnow_urls",
      withProject({ urls: ["https://text-humanize.com"] }),
    ],
    ["get_rank_tracker", withProject({})],
    ["get_keyword_metrics", withProject({ keywords: ["humanize ai text"] })],
    [
      "get_domain_keyword_suggestions",
      withProject({ domain: "text-humanize.com" }),
    ],
    [
      "search_local_businesses",
      withProject({
        query: "seo agency",
        near: { latitude: 33.5731, longitude: -7.5898, radiusKm: 5 },
      }),
    ],
    ["whoami", {}],
  ];

  if (!projectId) {
    report.note =
      "create_project returned no parseable id; provider calls run without projectId";
  }

  for (const [name, args] of calls) {
    if (args.projectId === null) delete args.projectId;
    results.push(await call(name, args));
  }

  report.results = results;
  report.summary = results.reduce((acc, r) => {
    acc[r.verdict] = (acc[r.verdict] ?? 0) + 1;
    return acc;
  }, {});
  report.finishedAt = new Date().toISOString();

  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    join(outDir, "mcp-runtime-probe.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(
    JSON.stringify(
      { toolsListed: report.toolsListed, summary: report.summary, projectId },
      null,
      2,
    ),
  );
  for (const r of results)
    console.log(`${r.verdict.padEnd(20)} ${r.tool}  ${r.detail.slice(0, 120)}`);
};

main().catch((err) => {
  console.error("probe crashed:", err);
  process.exit(1);
});
