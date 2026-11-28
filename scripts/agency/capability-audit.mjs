#!/usr/bin/env node
/**
 * Static capability audit for the OpenSEO MCP server and agent skills.
 *
 * Read-only: parses source, never executes a tool. Produces
 * docs/agency/capability-matrix.csv and docs/agency/audit-summary.json.
 *
 * Usage: node scripts/agency/capability-audit.mjs
 */
import {
  readFileSync,
  writeFileSync,
  readdirSync,
  statSync,
  mkdirSync,
} from "node:fs";
import { join, relative, basename, dirname } from "node:path";

const root = process.cwd();
const toolsDir = join(root, "src/server/mcp/tools");
const outDir = join(root, "docs/agency");

const SKIP_FILES = new Set([
  "tool-test-support.ts",
  "ai-visibility-output-schemas.ts",
  "local-seo-shared.ts",
]);

function read(p) {
  return readFileSync(p, "utf8");
}

function walk(dir, ext = [".ts", ".tsx", ".md"]) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walk(full, ext));
    else if (ext.some((e) => full.endsWith(e))) out.push(full);
  }
  return out;
}

function collapse(s) {
  return s
    .replace(/\s+/g, " ")
    .replace(/["'`]\s*\+\s*["'`]/g, "")
    .trim();
}

/**
 * Extract every tool definition from one file.
 *
 * Tools are declared either as a single `export const xTool = { name: ... }`
 * or inside an array (`export const xTools = [{ name: ... }, ...]`), so we
 * split on each `name: "<tool_name>"` and attribute it to the closest
 * preceding `export const`.
 */
function parseToolFile(file) {
  const src = read(file);
  const tools = [];
  const nameRe = /name:\s*"([a-z][a-z0-9_]{2,})"/g;
  const matches = [...src.matchAll(nameRe)];
  if (!matches.length) return tools;

  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const start = m.index;
    const end = i + 1 < matches.length ? matches[i + 1].index : src.length;
    const body = src.slice(start, end);

    const before = src.slice(0, start);
    const constMatch = [...before.matchAll(/export const (\w+)/g)].pop();
    const constName = constMatch ? constMatch[1] : "";

    const descStart = body.indexOf("description:");
    let descEnd = body.length;
    for (const marker of ["inputSchema", "annotations:", "handler:"]) {
      const at = body.indexOf(marker, descStart + 12);
      if (at !== -1 && at < descEnd) descEnd = at;
    }
    const rawDesc =
      descStart === -1
        ? ""
        : body.slice(descStart + "description:".length, descEnd);
    const description = collapse(
      rawDesc
        .replace(/,\s*$/, "")
        .replace(/^["'`]|["'`]$/g, "")
        .replace(/["'`]\s*\+\s*["'`]/g, ""),
    );

    const annotationAt = body.indexOf("annotations:");
    const annotationSlice =
      annotationAt === -1 ? "" : body.slice(annotationAt, annotationAt + 400);
    const flag = (key) => {
      const fm = annotationSlice.match(new RegExp(`${key}:\\s*(true|false)`));
      return fm ? fm[1] === "true" : null;
    };

    const handlerStart = body.indexOf("handler:");
    const handler = handlerStart === -1 ? "" : body.slice(handlerStart);

    tools.push({
      file: relative(root, file).replace(/\\/g, "/"),
      constName,
      name: m[1],
      title: (body.match(/title:\s*"([^"]+)"/) || [])[1] ?? "",
      description,
      readOnlyHint: flag("readOnlyHint"),
      destructiveHint: flag("destructiveHint"),
      openWorldHint: flag("openWorldHint"),
      hasAnnotations: annotationAt !== -1,
      projectScoped: body.includes("withMcpProjectAuth"),
      hasOutputSchema: /outputSchema:/.test(body),
      handlerSnippet: handler,
      handlerLen: handler.length,
    });
  }
  return tools;
}

const PROVIDER_SPECIFIERS = [
  [
    "dataforseo",
    /\/lib\/dataforseo(\/|$)|createDataforseoClient|dataforseo\.com\/v3/,
    "DataForSEO API",
    "paid per call (prepaid credits)",
  ],
  [
    "openrouter",
    /\/lib\/openrouter|openrouter\.ai|@ai-sdk\/|ai\/react|AIChatAgent|SamChatAgent/,
    "OpenRouter / AI SDK",
    "paid per token (Ollama works if repointed)",
  ],
  [
    "google-gsc",
    /\/features\/gsc\/|\/lib\/gsc|search-console|searchConsole/i,
    "Google Search Console API",
    "free, OAuth app required",
  ],
  [
    "google-ga4",
    /\/features\/ga4\/|\/lib\/ga4|google-analytics|analyticsadmin/i,
    "Google Analytics Admin/Data API",
    "free, OAuth app required",
  ],
  [
    "google-maps",
    /map-tiles|maps\.googleapis|google-maps/i,
    "Google Maps Platform",
    "paid per request",
  ],
  [
    "context",
    /context\.dev|\/lib\/context/i,
    "Context.dev rendering",
    "paid per page render",
  ],
  ["indexnow", /indexnow/i, "IndexNow (Bing/Yandex)", "free"],
  [
    "audit-engine",
    /SITE_AUDIT_WORKFLOW|AUDIT_ENGINE|site-audit-workflow|\/features\/audit\//,
    "OpenSEO audit worker (own Worker)",
    "own compute",
  ],
  ["shopify", /shopify/i, "Shopify storefront", "free (public crawl)"],
  ["trustpilot", /trustpilot/i, "Trustpilot API", "paid/hosted only"],
];

const KEY_EVIDENCE = [
  ["dataforseo", /\bDATAFORSEO_API_KEY\b|createDataforseoClient\(/],
  ["openrouter", /\bOPENROUTER_API_KEY\b/],
  ["google-gsc", /\bGSC_/],
  ["google-ga4", /\bGA4_/],
  ["google-maps", /\bGOOGLE_MAPS_API_KEY\b/],
  ["context", /\bCONTEXT_API_KEY\b/],
];

function detectProviders(text) {
  return PROVIDER_SPECIFIERS.flatMap(([id, re, label, cost]) => {
    const lines = text.split("\n").filter((line) => re.test(line));
    if (!lines.length) return [];
    return [{ id, label, cost, evidence: lines[0].trim().slice(0, 90) }];
  });
}

/**
 * Providers are reached through services, not named in the tool file. Follow
 * local imports two hops and judge on *import specifiers* only - body text
 * (comments, helper names) produces false positives, as does walking into
 * shared/db modules that every feature imports.
 */
const importCache = new Map();
const GENERIC_SKIP =
  /\/src\/(db|shared|types|client|routes|public)\/|worker-configuration|routeTree|\.test\.|\.d\.ts$/;

function resolveSpecifier(spec, fromFile) {
  let base;
  if (spec.startsWith("@/")) base = join(root, "src", spec.slice(2));
  else if (spec.startsWith(".")) base = join(dirname(fromFile), spec);
  else return null;
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, "index.ts"),
  ]) {
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      /* keep trying */
    }
  }
  return null;
}

function providerEvidenceFor(file, maxDepth = 1) {
  if (importCache.has(file)) return importCache.get(file);
  const seen = new Set();
  const queue = [{ file, depth: 0 }];
  const specs = [];
  const keyText = [];
  while (queue.length && seen.size < 60) {
    const { file: current, depth } = queue.shift();
    if (seen.has(current) || (depth > 0 && GENERIC_SKIP.test(current)))
      continue;
    seen.add(current);
    let src;
    try {
      src = read(current);
    } catch {
      continue;
    }
    if (depth === 0) keyText.push(src);
    const imports = [...src.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
    specs.push(...imports);
    if (depth >= maxDepth) continue;
    for (const spec of imports) {
      const resolved = resolveSpecifier(spec, current);
      if (resolved) queue.push({ file: resolved, depth: depth + 1 });
    }
  }
  const evidence = specs.join("\n") + "\n" + keyText.join("\n");
  importCache.set(file, evidence);
  return evidence;
}

const DB_MUTATION = [
  /\.insert\(/,
  /\.update\(/,
  /\.delete\(/,
  /insertInto\(/,
  /\.onConflict/,
  /db\.batch\(/,
];
const NAMED_WRITE =
  /^(create|add|save|set|remove|delete|run|submit|update|pin|complete)_/;

function classifyWrites(tool) {
  if (tool.destructiveHint === true) return "write-destructive";
  const dbWrite = DB_MUTATION.some((re) => re.test(tool.handlerSnippet));
  if (tool.readOnlyHint === true && !dbWrite) return "read";
  if (dbWrite) return "write";
  if (tool.readOnlyHint === false) return "read-with-side-effects";
  if (NAMED_WRITE.test(tool.name)) return "write";
  return "read";
}

function suitability(tool, kind, providers) {
  const paid = providers.some((p) => /paid/.test(p.cost));
  if (kind === "write-destructive") return "human approval required";
  if (kind === "write") return "needs approval gate";
  if (kind === "read-with-side-effects")
    return "safe with budget guard (mutates state/cost)";
  if (paid) return "safe with budget guard";
  return "safe (read-only)";
}

// ---------------------------------------------------------------- tools
const files = readdirSync(toolsDir)
  .filter(
    (f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !SKIP_FILES.has(f),
  )
  .map((f) => join(toolsDir, f));

const serverSrc = read(join(root, "src/server/mcp/server.ts"));
const testFiles = walk(join(root, "src")).filter((f) =>
  /\.test\.tsx?$/.test(f),
);
const testCorpus = testFiles.map((f) => [
  relative(root, f).replace(/\\/g, "/"),
  read(f),
]);

const toolRows = [];
for (const file of files) {
  const src = read(file);
  const providers = detectProviders(providerEvidenceFor(file));
  for (const tool of parseToolFile(file)) {
    const registered = new RegExp(`\\b${tool.constName}\\b`).test(serverSrc);
    const kind = classifyWrites(tool);
    const baseName = basename(file).replace(/\.ts$/, "");
    const refs = testCorpus
      .filter(
        ([p, text]) =>
          text.includes(`"${tool.name}"`) ||
          text.includes(`'${tool.name}'`) ||
          (tool.constName &&
            new RegExp(`\\b${tool.constName}\\b`).test(text)) ||
          p.includes(`/${baseName}.test.`),
      )
      .map(([p]) => p);
    const providerIds = providers.map((p) => p.id);
    if (!providerIds.length) providerIds.push("none");

    const cost = providers.length
      ? [...new Set(providers.map((p) => p.cost))].join("; ")
      : "none";
    const provider = providers.length
      ? [...new Set(providers.map((p) => p.label))].join("; ")
      : "none (local DB only)";

    const structuralOk = Boolean(
      tool.name && tool.description && tool.hasOutputSchema,
    );
    const needsCredential = providers.some((p) =>
      [
        "dataforseo",
        "openrouter",
        "google-gsc",
        "google-ga4",
        "google-maps",
        "context",
        "trustpilot",
      ].includes(p.id),
    );
    let classification;
    let classReason;
    if (!registered) {
      classification = "missing";
      classReason = "defined but never imported by server.ts";
    } else if (!structuralOk) {
      classification = "blocked";
      classReason = `incomplete definition (description=${Boolean(tool.description)}, outputSchema=${tool.hasOutputSchema})`;
    } else if (needsCredential) {
      classification = "blocked";
      classReason = `requires ${providers
        .filter((p) =>
          [
            "dataforseo",
            "openrouter",
            "google-gsc",
            "google-ga4",
            "google-maps",
            "context",
            "trustpilot",
          ].includes(p.id),
        )
        .map((p) => p.id)
        .join(",")} credential, absent from local env`;
    } else {
      classification = "partially verified";
      classReason = "registered + well-formed; waiting on runtime probe";
    }

    toolRows.push({
      name: tool.name,
      path: tool.file,
      functionality: tool.description.slice(0, 240).replace(/"/g, "'"),
      provider,
      cost,
      auth: tool.projectScoped
        ? "MCP OAuth or API key + project access in caller's org"
        : "MCP OAuth or API key (account scope)",
      kind,
      tests: refs.length
        ? `${refs.length} ref(s): ${refs.slice(0, 2).join("; ")}`
        : "none found",
      verification: `static only - ${registered ? "registered" : "NOT registered"}; ${
        tool.hasOutputSchema ? "output schema" : "no output schema"
      }; handler ${tool.handlerLen} chars`,
      suitability: suitability(tool, kind, providers),
      classification,
      classReason,
      providersMatched: providers.map((p) => p.id).join(",") || "none",
      annotations: `readOnly=${tool.readOnlyHint} destructive=${tool.destructiveHint} openWorld=${tool.openWorldHint}`,
      title: tool.title,
    });
  }
}

// ---------------------------------------------------------------- skills
const skillsRoot = join(root, ".agents/skills");
const skillRows = [];
const toolNames = new Set(toolRows.map((t) => t.name));

for (const dir of readdirSync(skillsRoot)) {
  const p = join(skillsRoot, dir, "SKILL.md");
  let src;
  try {
    src = read(p);
  } catch {
    continue;
  }
  const fm = src.match(/^---\n([\s\S]*?)\n---/);
  const front = fm ? fm[1] : "";
  const name =
    (front.match(/^name:\s*(.+)$/m) || [])[1]
      ?.trim()
      .replace(/^["']|["']$/g, "") ?? dir;
  const descRaw = (front.match(/^description:\s*([\s\S]*?)$/m) || [])[1] ?? "";
  const description = collapse(descRaw);

  // Tool names this skill expects to exist.
  const referenced = [
    ...new Set(src.match(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+){1,4}\b/g) ?? []),
  ].filter((n) =>
    /^(get|list|create|add|remove|save|run|estimate|delete|update|find|explore|complete|pin|inspect|generate|export|submit|whoami|search)_/.test(
      n,
    ),
  );
  const knownRefs = referenced.filter((n) => toolNames.has(n));
  const missingRefs = referenced.filter((n) => !toolNames.has(n));

  const providers = detectProviders(src);
  const scripts = (src.match(/scripts\/[\w./-]+/g) ?? []).slice(0, 3);

  skillRows.push({
    name,
    path: relative(root, p).replace(/\\/g, "/"),
    functionality: description.slice(0, 240).replace(/"/g, "'"),
    provider: providers.length
      ? [...new Set(providers.map((x) => x.label))].join("; ")
      : "none (prompt only)",
    cost: providers.length
      ? [...new Set(providers.map((x) => x.cost))].join("; ")
      : "none",
    auth: "inherits MCP client auth; no own credentials",
    kind: "read (instructions)",
    tests: scripts.length ? `helper scripts: ${scripts.join(", ")}` : "none",
    verification: `static only - frontmatter ${fm ? "ok" : "MISSING"}; ${
      knownRefs.length
    } known tool ref(s); ${missingRefs.length} unknown ref(s)${missingRefs.length ? `: ${missingRefs.slice(0, 4).join(", ")}` : ""}`,
    suitability:
      missingRefs.length > 0
        ? "needs review (references unknown tools)"
        : "safe (instructions)",
    classification: fm ? "partially verified" : "blocked",
    annotations: `tools referenced: ${knownRefs.length}`,
    title: name,
  });
}

// ---------------------------------------------------------------- output
mkdirSync(outDir, { recursive: true });

const COLS = [
  "type",
  "name",
  "title",
  "path",
  "functionality",
  "provider",
  "cost",
  "auth",
  "kind",
  "tests",
  "verification",
  "suitability",
  "classification",
  "classReason",
  "providersMatched",
  "annotations",
];

const csvEscape = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const csv = [
  COLS.join(","),
  ...[
    ...toolRows.map((r) => ({ type: "mcp-tool", ...r })),
    ...skillRows.map((r) => ({ type: "skill", ...r })),
  ].map((r) => COLS.map((c) => csvEscape(r[c])).join(",")),
].join("\n");
writeFileSync(join(outDir, "capability-matrix.csv"), csv + "\n");

const count = (arr, key) =>
  arr.reduce((acc, r) => ((acc[r[key]] = (acc[r[key]] ?? 0) + 1), acc), {});

const summary = {
  generated: new Date().toISOString(),
  extractor: "scripts/agency/capability-audit.mjs (static, no execution)",
  tools: {
    total: toolRows.length,
    byClassification: count(toolRows, "classification"),
    byKind: count(toolRows, "kind"),
    registered: toolRows.filter(
      (r) => !r.verification.includes("NOT registered"),
    ).length,
    withTests: toolRows.filter((r) => r.tests !== "none found").length,
    writeTools: toolRows
      .filter((r) => r.kind.startsWith("write"))
      .map((r) => r.name),
  },
  skills: {
    total: skillRows.length,
    byClassification: count(skillRows, "classification"),
    withUnknownToolRefs: skillRows.filter((r) =>
      r.suitability.includes("needs review"),
    ).length,
  },
};
writeFileSync(
  join(outDir, "audit-summary.json"),
  JSON.stringify(summary, null, 2),
);

console.log(JSON.stringify(summary, null, 2));
console.log(`\nCSV: ${relative(root, join(outDir, "capability-matrix.csv"))}`);
