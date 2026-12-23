export const CC_WEBGRAPH_SOURCE_ID = "common-crawl/webgraph";
export const CC_WEBGRAPH_TRANSFORM_VERSION = "cc-webgraph-pagerank/1.0";

type PageRankEntry = {
  /** Raw probability-mass PageRank (sums to ~1 across all graph nodes). */
  rank: number;
  /** Deterministic log-scaled 0..100 centrality score relative to this graph. */
  score: number;
};

type CommonCrawlDomainRecord = {
  id: string;
  organizationId: string;
  domain: string;
  sourceId: typeof CC_WEBGRAPH_SOURCE_ID;
  domainRating: number;
  confidence: "medium";
  firstSeenAt: string;
  lastSeenAt: string;
  updatedAt: string;
};

type CommonCrawlEdgeRecord = {
  id: string;
  organizationId: string;
  targetDomain: string;
  sourceDomain: string;
  sourceUrl: string;
  targetUrl: string;
  anchor: null;
  relAttributesJson: "[]";
  /** WebGraph does not store HTML rel attributes; leave null until HTTP-verified. */
  isDofollow: null;
  isLost: false;
  isBroken: false;
  /** Never fabricate spam scores from graph edges alone. */
  spamScore: null;
  sourceId: typeof CC_WEBGRAPH_SOURCE_ID;
  confidence: "medium";
  firstSeenAt: string;
  lastSeenAt: string;
  updatedAt: string;
};

/** Converts Common Crawl reverse-DNS notation (e.g. `com.example`) to `example.com`. */
export function reverseDomainName(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/\.+$/, "");
  if (!cleaned) return "";
  const labels = cleaned.split(".");
  labels.reverse();
  return labels.join(".");
}

export function parseVerticesText(
  text: string,
  options: { reverse?: boolean } = {},
): Map<number, string> {
  const reverse = options.reverse ?? true;
  const vertices = new Map<number, string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;
    const id = Number.parseInt(parts[0], 10);
    if (!Number.isInteger(id) || id < 0) continue;
    const domain = reverse
      ? reverseDomainName(parts[1])
      : parts[1]
          .trim()
          .toLowerCase()
          .replace(/^www\./, "");
    if (!domain) continue;
    vertices.set(id, domain);
  }
  return vertices;
}

export function parseEdgesText(text: string): Array<[number, number]> {
  const edges: Array<[number, number]> = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;
    const fromId = Number.parseInt(parts[0], 10);
    const toId = Number.parseInt(parts[1], 10);
    if (!Number.isInteger(fromId) || !Number.isInteger(toId)) continue;
    if (fromId < 0 || toId < 0 || fromId === toId) continue;
    edges.push([fromId, toId]);
  }
  return edges;
}

/**
 * Computes iterative PageRank with dangling-node redistribution so total
 * probability mass stays ~1.0, then normalizes to a log-scaled 0..100 score.
 */
export function computePageRank(
  nodeIds: readonly number[],
  edges: ReadonlyArray<readonly [number, number]>,
  options: { damping?: number; iterations?: number; tolerance?: number } = {},
): Map<number, PageRankEntry> {
  const result = new Map<number, PageRankEntry>();
  const uniqueNodes = Array.from(new Set(nodeIds));
  const n = uniqueNodes.length;
  if (n === 0) return result;

  const damping = options.damping ?? 0.85;
  const iterations = options.iterations ?? 40;
  const tolerance = options.tolerance ?? 1e-8;

  const nodeIndex = new Map<number, number>();
  uniqueNodes.forEach((id, idx) => nodeIndex.set(id, idx));

  const outDegree = new Float64Array(n);
  const inbound: number[][] = Array.from({ length: n }, () => []);
  for (const [fromId, toId] of edges) {
    const u = nodeIndex.get(fromId);
    const v = nodeIndex.get(toId);
    if (u === undefined || v === undefined || u === v) continue;
    outDegree[u] += 1;
    inbound[v].push(u);
  }

  let ranks = new Float64Array(n).fill(1 / n);
  let next = new Float64Array(n);

  for (let iter = 0; iter < iterations; iter += 1) {
    let danglingMass = 0;
    for (let i = 0; i < n; i += 1) {
      if (outDegree[i] === 0) danglingMass += ranks[i];
    }
    const base = (1 - damping) / n + (damping * danglingMass) / n;
    let delta = 0;
    for (let v = 0; v < n; v += 1) {
      let sum = 0;
      const incoming = inbound[v];
      for (const u of incoming) {
        sum += ranks[u] / outDegree[u];
      }
      const value = base + damping * sum;
      next[v] = value;
      delta += Math.abs(value - ranks[v]);
    }
    const swap = ranks;
    ranks = next;
    next = swap;
    if (delta < tolerance) break;
  }

  const logRanks = Array.from(ranks, (r) => Math.log(Math.max(r, 1e-18)));
  const minLog = Math.min(...logRanks);
  const maxLog = Math.max(...logRanks);
  const span = maxLog - minLog;

  for (let i = 0; i < n; i += 1) {
    const score =
      span < 1e-12
        ? 50
        : Math.max(
            0,
            Math.min(100, Math.round(((logRanks[i] - minLog) / span) * 100)),
          );
    result.set(uniqueNodes[i], { rank: ranks[i], score });
  }
  return result;
}

export function buildCommonCrawlImportRecords(input: {
  organizationId: string;
  vertices: Map<number, string>;
  edges: ReadonlyArray<readonly [number, number]>;
  targetDomain?: string;
  observedAt?: string;
  limit?: number;
}): {
  transformationVersion: typeof CC_WEBGRAPH_TRANSFORM_VERSION;
  sourceId: typeof CC_WEBGRAPH_SOURCE_ID;
  domains: CommonCrawlDomainRecord[];
  edges: CommonCrawlEdgeRecord[];
} {
  const observedAt = input.observedAt ?? new Date().toISOString();
  const limit = Math.min(Math.max(input.limit ?? 500, 1), 10_000);
  const normalizedTarget = input.targetDomain
    ? input.targetDomain
        .trim()
        .toLowerCase()
        .replace(/^www\./, "")
    : null;

  const nodeIds = Array.from(input.vertices.keys());
  const validEdges = input.edges.filter(
    ([u, v]) => input.vertices.has(u) && input.vertices.has(v),
  );
  const ranks = computePageRank(nodeIds, validEdges);

  const seenEdges = new Set<string>();
  const edgeRecords: CommonCrawlEdgeRecord[] = [];
  const referencedDomains = new Set<string>();

  for (const [fromId, toId] of validEdges) {
    const sourceDomain = input.vertices.get(fromId);
    const targetDomain = input.vertices.get(toId);
    if (!sourceDomain || !targetDomain) continue;
    if (normalizedTarget && targetDomain !== normalizedTarget) continue;
    const edgeKey = `${sourceDomain}->${targetDomain}`;
    if (seenEdges.has(edgeKey)) continue;
    seenEdges.add(edgeKey);
    referencedDomains.add(sourceDomain);
    referencedDomains.add(targetDomain);

    edgeRecords.push({
      id: `ble_${crypto.randomUUID()}`,
      organizationId: input.organizationId,
      targetDomain,
      sourceDomain,
      sourceUrl: `https://${sourceDomain}/`,
      targetUrl: `https://${targetDomain}/`,
      anchor: null,
      relAttributesJson: "[]",
      isDofollow: null,
      isLost: false,
      isBroken: false,
      spamScore: null,
      sourceId: CC_WEBGRAPH_SOURCE_ID,
      confidence: "medium",
      firstSeenAt: observedAt,
      lastSeenAt: observedAt,
      updatedAt: observedAt,
    });
    if (edgeRecords.length >= limit) break;
  }

  const bestScoreByDomain = new Map<string, number>();
  for (const [id, domain] of input.vertices.entries()) {
    if (!referencedDomains.has(domain)) continue;
    const score = ranks.get(id)?.score;
    if (score === undefined) continue;
    const current = bestScoreByDomain.get(domain);
    if (current === undefined || score > current) {
      bestScoreByDomain.set(domain, score);
    }
  }

  const sortedDomains = Array.from(bestScoreByDomain.entries());
  sortedDomains.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const domains: CommonCrawlDomainRecord[] = sortedDomains.map(
    ([domain, domainRating]) => ({
      id: `bld_${crypto.randomUUID()}`,
      organizationId: input.organizationId,
      domain,
      sourceId: CC_WEBGRAPH_SOURCE_ID,
      domainRating,
      confidence: "medium",
      firstSeenAt: observedAt,
      lastSeenAt: observedAt,
      updatedAt: observedAt,
    }),
  );

  return {
    transformationVersion: CC_WEBGRAPH_TRANSFORM_VERSION,
    sourceId: CC_WEBGRAPH_SOURCE_ID,
    domains,
    edges: edgeRecords,
  };
}
