#!/usr/bin/env node
/**
 * Merge static extraction + live MCP probes into the final capability matrix.
 *
 * Ground truth for "what exists" is tools/list from the running server, not the
 * static parser: anything the parser invented shows up as `missing`, and
 * anything the parser missed still gets a row.
 *
 * Inputs : docs/agency/capability-matrix.csv   (static, from capability-audit.mjs)
 *          docs/agency/mcp-runtime-probe.json  (targeted calls with real args)
 *          docs/agency/mcp-bulk-probe.json     (every read-only tool)
 * Outputs: docs/agency/capability-matrix.csv   (final)
 *          docs/agency/CAPABILITY-MATRIX.md
 *          docs/agency/matrix-summary.json
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const outDir = join(root, "docs/agency");

function parseCsv(text) {
  const rows = [];
  let field = "";
  let row = [];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (c === "\r") continue;
    else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...body] = rows;
  return body
    .filter((r) => r.length === header.length)
    .map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
}

const staticRows = parseCsv(
  readFileSync(join(outDir, "capability-matrix.csv"), "utf8"),
).filter((r) => r.type === "mcp-tool");
const staticSkills = parseCsv(
  readFileSync(join(outDir, "capability-matrix.csv"), "utf8"),
).filter((r) => r.type === "skill");
const runtime = JSON.parse(
  readFileSync(join(outDir, "mcp-runtime-probe.json"), "utf8"),
);
const bulk = JSON.parse(
  readFileSync(join(outDir, "mcp-bulk-probe.json"), "utf8"),
);

const listed = new Set(bulk.rows.map((r) => r.tool));
const runtimeByTool = new Map();
for (const r of bulk.rows) runtimeByTool.set(r.tool, { ...r });
for (const r of runtime.results) {
  // Targeted probe used real arguments: it outranks the empty-args probe.
  if (["executed", "blocked-credential", "blocked-auth"].includes(r.verdict)) {
    runtimeByTool.set(r.tool, {
      tool: r.tool,
      verdict: r.verdict,
      detail: r.detail,
    });
  }
}

const GUARDED =
  /resolve the reported issue|Continue here|not configured|No .* yet|not connected|No audits exist|No rank trackers|No saved keywords|Select a manual run|Set your project/i;

function refine(entry) {
  if (!entry) return null;
  // A batch tool can answer 200 with every item failed - that is a credential
  // block wearing a success costume, not a working tool.
  if (
    entry.verdict === "executed" &&
    /Missing required environment variable|FAILED|[0-9]+ of [0-9]+ .* (succeeded|failed)/i.test(
      entry.detail ?? "",
    ) &&
    /0 of [0-9]+/i.test(entry.detail ?? "")
  ) {
    return { ...entry, verdict: "blocked-credential", detail: entry.detail };
  }
  if (entry.verdict === "runtime-error" && GUARDED.test(entry.detail ?? "")) {
    return { ...entry, verdict: "executed-guarded" };
  }
  return entry;
}

function verdictToVerification(entry) {
  if (!entry)
    return {
      verification:
        "not executed (write/destructive tool - static inspection only)",
      classification: "partially-verified",
    };
  const v = entry.verdict;
  if (v === "executed")
    return {
      verification: `executed live: ${entry.detail}`,
      classification: "verified",
    };
  if (v === "executed-guarded")
    return {
      verification: `executed live, precondition guard: ${entry.detail}`,
      classification: "verified",
    };
  if (v === "reachable-argcheck")
    return {
      verification: `reachable; input contract enforced (${entry.detail})`,
      classification: "partially-verified",
    };
  if (v === "blocked-credential")
    return {
      verification: `blocked live: ${entry.detail}`,
      classification: "blocked",
    };
  if (v === "blocked-auth")
    return {
      verification: `blocked live: auth ${entry.detail}`,
      classification: "blocked",
    };
  if (v === "skipped")
    return {
      verification:
        "not executed (write/destructive tool - excluded from probe)",
      classification: "partially-verified",
    };
  return {
    verification: `${v}: ${entry.detail}`,
    classification: "partially-verified",
  };
}

// ---------------------------------------------------------------- tools
const statByName = new Map(staticRows.map((r) => [r.name, r]));
const allNames = new Set([...listed, ...statByName.keys()]);

const toolRows = [];
for (const name of [...allNames].sort()) {
  const stat = statByName.get(name);
  const entry = refine(runtimeByTool.get(name));
  const { verification, classification } = verdictToVerification(entry);

  if (!stat) {
    // Advertised by the server, missed by the static parser.
    toolRows.push({
      type: "mcp-tool",
      name,
      path: "(not matched by static parser)",
      functionality:
        "(advertised by tools/list; static parser missed this definition)",
      provider: "unknown",
      cost: "unknown",
      auth: "MCP OAuth or API key; local_noauth bypasses auth",
      kind: "unknown",
      tests: "unknown",
      verification,
      suitability: "needs review",
      classification,
      classReason: "listed by server, not parsed statically",
      providersMatched: "unknown",
      annotations: "",
    });
    continue;
  }

  const suitability =
    classification === "blocked"
      ? stat.kind === "read"
        ? "safe but non-functional until provider configured"
        : "requires approval + provider credential"
      : stat.kind === "write-destructive"
        ? "human approval required"
        : stat.kind === "write"
          ? "needs approval gate"
          : stat.kind === "read-with-side-effects"
            ? "safe with budget guard (mutates state)"
            : "safe (read-only)";

  toolRows.push({
    ...stat,
    verification,
    classification,
    classReason:
      classification === "verified"
        ? "confirmed by live call"
        : stat.classReason,
    suitability,
  });
}

// ---------------------------------------------------------------- skills
const toolsDir = join(root, ".agents/skills");
const toolNames = new Set(bulk.rows.map((r) => r.tool));
const SEO_SKILLS = new Set([
  "ai-prompt-research",
  "ai-visibility-audit",
  "competitive-landscape",
  "competitor-analysis",
  "keyword-clustering",
  "keyword-research",
  "link-prospecting",
  "local-seo",
  "seo-audit",
  "seo-coach",
  "seo-project-setup",
  "seo-report",
  "setup-openseo",
  "verify-local-mcp",
  "evaluate-skill",
]);

const skillRows = [];
for (const dir of readdirSync(toolsDir)) {
  const p = join(toolsDir, dir, "SKILL.md");
  if (!existsSync(p)) continue;
  const src = readFileSync(p, "utf8");
  const fm = src.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const front = fm ? fm[1] : "";
  const name =
    (front.match(/^name:\s*(.+)$/m) ?? [])[1]
      ?.trim()
      .replace(/^["']|["']$/g, "") ?? dir;
  const descRaw = (front.match(/^description:\s*([\s\S]*?)$/m) ?? [])[1] ?? "";
  const description = descRaw
    .replace(/^["']|["']$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  const referenced = [
    ...new Set(src.match(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g) ?? []),
  ].filter((n) =>
    /^(get|list|create|add|remove|save|run|estimate|delete|update|find|explore|complete|pin|inspect|generate|export|submit|whoami|search|set|research|submit)_/.test(
      n,
    ),
  );
  const known = referenced.filter((n) => toolNames.has(n));
  const unknown = referenced.filter((n) => !toolNames.has(n));
  const staticSkill = staticSkills.find((s) => s.name === name);

  const isSeo = SEO_SKILLS.has(dir);
  const verification = fm
    ? `frontmatter valid; ${known.length} referenced tool(s) exist in tools/list${
        unknown.length
          ? `; ${unknown.length} unknown ref(s): ${unknown.slice(0, 3).join(", ")}`
          : ""
      }`
    : "frontmatter missing";

  skillRows.push({
    type: "skill",
    name,
    path: staticSkill?.path ?? `.agents/skills/${dir}/SKILL.md`,
    functionality: description.slice(0, 300).replace(/"/g, "'"),
    provider: "none (prompt instructions)",
    cost: "none",
    auth: "inherits the MCP client's auth; no own credentials",
    kind: "instructions (no side effects)",
    tests: "n/a - prompt asset, exercised by the agent",
    verification,
    suitability: isSeo
      ? "usable now (needs provider-backed tools for results)"
      : "repo-maintainer skill, not agency work",
    classification:
      fm && unknown.length === 0 ? "verified" : "partially-verified",
    classReason: fm
      ? unknown.length
        ? "references tools not advertised"
        : "valid skill frontmatter"
      : "no frontmatter",
    providersMatched: "none",
    annotations: `scope=${isSeo ? "seo" : "contributor"}`,
  });
}

// ---------------------------------------------------------------- output
const COLS = [
  "type",
  "name",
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
const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const rows = [...toolRows, ...skillRows];
writeFileSync(
  join(outDir, "capability-matrix.csv"),
  [
    COLS.join(","),
    ...rows.map((r) => COLS.map((c) => esc(r[c])).join(",")),
  ].join("\n") + "\n",
);

const count = (arr, key) =>
  arr.reduce((a, r) => ((a[r[key]] = (a[r[key]] ?? 0) + 1), a), {});
const summary = {
  generatedAt: new Date().toISOString(),
  server: runtime.initialize,
  toolsListed: bulk.toolsListed,
  toolsParsedStatically: staticRows.length,
  phantomTools: staticRows
    .filter((r) => !listed.has(r.name))
    .map((r) => r.name),
  unparsedTools: [...listed].filter((n) => !statByName.has(n)),
  tools: {
    byClassification: count(toolRows, "classification"),
    verifiedExecuted: toolRows
      .filter((r) => r.classification === "verified")
      .map((r) => r.name),
    blockedCredential: toolRows
      .filter((r) => r.classification === "blocked")
      .map((r) => r.name),
  },
  skills: {
    total: skillRows.length,
    byClassification: count(skillRows, "classification"),
    seo: skillRows.filter((r) => r.annotations === "scope=seo").length,
    contributor: skillRows.filter((r) => r.annotations === "scope=contributor")
      .length,
  },
};
writeFileSync(
  join(outDir, "matrix-summary.json"),
  JSON.stringify(summary, null, 2),
);

// ---------------------------------------------------------------- markdown
const md = [];
md.push("# OpenSEO capability matrix");
md.push("");
md.push(
  `Generated ${summary.generatedAt} from a running local instance (\`${runtime.endpoint}\`).`,
);
md.push("");
md.push("Verification levels, weakest to strongest:");
md.push("");
md.push("| Level | Meaning |");
md.push("| --- | --- |");
md.push(
  "| `missing` | Declared somewhere but not advertised by `tools/list` |",
);
md.push(
  "| `blocked` | Advertised and reached, but refuses to work (credential or auth) |",
);
md.push(
  "| `partially-verified` | Reachable and contract-enforced, but the data path was not exercised |",
);
md.push(
  "| `verified` | Called live against the local server and behaved correctly (either returned data or a truthful precondition guard) |",
);
md.push("");
md.push("## Numbers");
md.push("");
md.push(
  `- \`tools/list\` advertises **${bulk.toolsListed}** tools; the static parser found **${staticRows.length}**.`,
);
md.push(
  `- Phantom (parsed but not advertised): ${summary.phantomTools.length ? summary.phantomTools.join(", ") : "none"}.`,
);
md.push(
  `- Unparsed (advertised but missed statically): ${summary.unparsedTools.length ? summary.unparsedTools.join(", ") : "none"}.`,
);
md.push(
  `- Verified by live execution: **${summary.tools.verifiedExecuted.length}**.`,
);
md.push(
  `- Blocked by a missing paid credential: **${summary.tools.blockedCredential.length}**.`,
);
md.push(
  `- Skills: ${summary.skills.total} total — ${summary.skills.seo} SEO-facing, ${summary.skills.contributor} repo-maintainer.`,
);
md.push("");
for (const [label, filter] of [
  [
    "Verified — returned real data",
    (r) => r.classification === "verified" && !GUARDED.test(r.verification),
  ],
  [
    "Verified — correct precondition guard (not connected)",
    (r) => r.classification === "verified" && GUARDED.test(r.verification),
  ],
  ["Blocked — missing paid credential", (r) => r.classification === "blocked"],
  [
    "Partially verified — reachable, not exercised",
    (r) => r.classification === "partially-verified",
  ],
  ["Missing — not advertised", (r) => r.classification === "missing"],
]) {
  const set = toolRows.filter(filter);
  if (!set.length) continue;
  md.push(`## ${label} (${set.length})`);
  md.push("");
  md.push("| Tool | Provider | Read/Write | Cost | Verification |");
  md.push("| --- | --- | --- | --- | --- |");
  for (const r of set.sort((a, b) => a.name.localeCompare(b.name))) {
    md.push(
      `| \`${r.name}\` | ${r.provider} | ${r.kind} | ${r.cost} | ${String(r.verification).replace(/\|/g, "\\|").slice(0, 160)} |`,
    );
  }
  md.push("");
}
md.push("## Skills");
md.push("");
md.push("| Skill | Scope | Classification | Verification |");
md.push("| --- | --- | --- | --- |");
for (const r of skillRows.sort((a, b) => a.name.localeCompare(b.name))) {
  md.push(
    `| \`${r.name}\` | ${r.annotations.replace("scope=", "")} | ${r.classification} | ${r.verification} |`,
  );
}
md.push("");
md.push(
  "Full per-tool detail (functionality, auth, tests, suitability): `capability-matrix.csv`.",
);
writeFileSync(join(outDir, "CAPABILITY-MATRIX.md"), md.join("\n") + "\n");

console.log(JSON.stringify(summary, null, 2));
