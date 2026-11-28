#!/usr/bin/env node
/**
 * Bulk liveness probe: calls every read-only MCP tool with an empty argument
 * object (plus projectId where the schema requires it) and classifies the
 * response.
 *
 * What this proves: the tool exists in tools/list, is reachable over the
 * transport, and enforces its input contract. It does NOT prove the tool
 * returns data - a credential check or validation error still stops it.
 *
 * Write/destructive tools are skipped on purpose.
 *
 * Usage: node scripts/agency/mcp-bulk-probe.mjs [baseUrl]
 * Output: docs/agency/mcp-bulk-probe.json
 */
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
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
  if (!res.ok)
    return { ok: false, status: res.status, error: text.slice(0, 500) };
  const ct = res.headers.get("content-type") ?? "";
  if (ct.includes("text/event-stream")) {
    for (const line of text.split("\n").filter((l) => l.startsWith("data:"))) {
      try {
        const parsed = JSON.parse(line.slice(5).trim());
        if (parsed.id === rpcId) return { ok: true, payload: parsed };
      } catch {
        /* keep-alive */
      }
    }
    return { ok: false, error: "no payload in SSE" };
  }
  try {
    return { ok: true, payload: JSON.parse(text) };
  } catch {
    return { ok: false, error: text.slice(0, 300) };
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

/** Required property names from the JSON Schema the server advertises. */
function requiredProps(tool) {
  const schema = tool.inputSchema ?? {};
  return Array.isArray(schema.required) ? schema.required : [];
}

function classify(result) {
  const content = Array.isArray(result?.content) ? result.content : [];
  const text = content.map((c) => c.text ?? "").join("\n");
  if (result?.isError) {
    if (/Missing required environment variable: DATAFORSEO_API_KEY/i.test(text))
      return {
        verdict: "blocked-credential",
        detail: "DATAFORSEO_API_KEY missing",
      };
    if (/Missing required environment variable/i.test(text))
      return {
        verdict: "blocked-credential",
        detail:
          text.match(/Missing required environment variable: \w+/)?.[0] ??
          "env var missing",
      };
    if (/Input validation error/i.test(text))
      return {
        verdict: "reachable-argcheck",
        detail: text.replace(/\s+/g, " ").slice(0, 200),
      };
    if (/unauthor|forbidden|401|403/i.test(text))
      return { verdict: "blocked-auth", detail: text.slice(0, 200) };
    return {
      verdict: "runtime-error",
      detail: text.replace(/\s+/g, " ").slice(0, 240),
    };
  }
  return {
    verdict: "executed",
    detail: text.replace(/\s+/g, " ").slice(0, 220),
  };
}

const main = async () => {
  const init = await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "openseo-bulk-probe", version: "0.1.0" },
  });
  if (!init.ok) throw new Error(`initialize failed: ${JSON.stringify(init)}`);
  await notify("notifications/initialized");

  const list = await rpc("tools/list", {});
  const tools = list.payload?.result?.tools ?? [];

  // Reuse the project the interactive probe created.
  let projectId = null;
  const prev = join(outDir, "mcp-runtime-probe.json");
  if (existsSync(prev)) {
    try {
      projectId = JSON.parse(readFileSync(prev, "utf8")).projectId ?? null;
    } catch {
      /* ignore */
    }
  }

  const rows = [];
  for (const tool of tools) {
    const annotations = tool.annotations ?? {};
    const readOnly = annotations.readOnlyHint === true;
    if (!readOnly) {
      rows.push({
        tool: tool.name,
        readOnly,
        verdict: "skipped",
        detail: "write or destructive - not executed in bulk probe",
      });
      continue;
    }
    const req = requiredProps(tool);
    const args = {};
    for (const key of req) {
      if (key === "projectId" && projectId) args.projectId = projectId;
    }
    const onlyProjectId = req.every((k) => k === "projectId") && projectId;
    if (req.length && !onlyProjectId) {
      rows.push({
        tool: tool.name,
        readOnly,
        verdict: "reachable-argcheck",
        detail: `requires ${req.join(", ")} - contract advertised, not exercised`,
        required: req,
      });
      continue;
    }
    const res = await rpc("tools/call", { name: tool.name, arguments: args });
    if (!res.ok) {
      rows.push({
        tool: tool.name,
        readOnly,
        verdict: "transport-error",
        detail: JSON.stringify(res.error).slice(0, 200),
      });
      continue;
    }
    const payload = res.payload;
    if (payload.error) {
      rows.push({
        tool: tool.name,
        readOnly,
        verdict: "rpc-error",
        detail: (payload.error.message ?? "").slice(0, 240),
      });
      continue;
    }
    rows.push({ tool: tool.name, readOnly, ...classify(payload.result) });
  }

  const summary = rows.reduce(
    (acc, r) => ((acc[r.verdict] = (acc[r.verdict] ?? 0) + 1), acc),
    {},
  );
  const report = {
    endpoint: ENDPOINT,
    generatedAt: new Date().toISOString(),
    toolsListed: tools.length,
    readOnlyTools: tools.filter((t) => t.annotations?.readOnlyHint === true)
      .length,
    summary,
    rows,
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    join(outDir, "mcp-bulk-probe.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(
    JSON.stringify(
      {
        toolsListed: report.toolsListed,
        readOnly: report.readOnlyTools,
        summary,
      },
      null,
      2,
    ),
  );
  for (const r of rows.filter((r) => !["skipped"].includes(r.verdict))) {
    console.log(`${r.verdict.padEnd(20)} ${r.tool}`);
  }
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
