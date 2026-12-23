import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import {
  CC_WEBGRAPH_RANKS_TRANSFORM_VERSION,
  CC_WEBGRAPH_SOURCE_ID,
  CC_WEBGRAPH_STREAM_SLICE_TRANSFORM_VERSION,
  CC_WEBGRAPH_TRANSFORM_VERSION,
  computePageRank,
  parseEdgeLine,
  parseRankLine,
  parseVertexLine,
  scoreFromGlobalPageRank,
  type CommonCrawlDomainRecord,
  type CommonCrawlEdgeRecord,
} from "./commonCrawlGraph";

type StreamCommonCrawlOptions = {
  organizationId: string;
  verticesSource: string;
  edgesSource: string;
  ranksSource?: string;
  targetDomain?: string;
  reverse?: boolean;
  limit?: number;
  maxVertices?: number;
  maxEdges?: number;
  maxVertexLines?: number;
  maxEdgeLines?: number;
  maxRankLines?: number;
  observedAt?: string;
};

export type StreamCommonCrawlResult = {
  transformationVersion:
    | typeof CC_WEBGRAPH_TRANSFORM_VERSION
    | typeof CC_WEBGRAPH_RANKS_TRANSFORM_VERSION
    | typeof CC_WEBGRAPH_STREAM_SLICE_TRANSFORM_VERSION;
  sourceId: typeof CC_WEBGRAPH_SOURCE_ID;
  domains: CommonCrawlDomainRecord[];
  edges: CommonCrawlEdgeRecord[];
  stats: {
    verticesScanned: number;
    verticesRetained: number;
    edgesScanned: number;
    edgesMatched: number;
    ranksScanned: number;
    boundedMode: boolean;
    globalMaxPrVal: number | null;
  };
};

async function* readWebBody(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<Uint8Array> {
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      if (value) yield value;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function isHttpSource(source: string): boolean {
  return source.startsWith("http://") || source.startsWith("https://");
}

function normalizeTargetDomain(raw: string | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
  return cleaned || null;
}

/**
 * Streams lines from a local plain/gzip file or an HTTP(S) plain/gzip URL
 * using constant decompression memory (no `readFileSync` or `gunzipSync`).
 */
export async function forEachLineStream(
  source: string,
  onLine: (line: string) => void | boolean,
  options: { maxLines?: number } = {},
): Promise<number> {
  const maxLines = options.maxLines;
  const lower = source.split("?")[0].toLowerCase();
  let abortController: AbortController | null = null;
  let rawStream: Readable;
  let shouldGunzip = lower.endsWith(".gz");

  if (isHttpSource(source)) {
    abortController = new AbortController();
    const response = await fetch(source, { signal: abortController.signal });
    if (!response.ok || !response.body) {
      throw new Error(
        `Failed to stream ${source}: HTTP ${response.status} ${response.statusText}`,
      );
    }
    const contentEncoding = (
      response.headers.get("content-encoding") ?? ""
    ).toLowerCase();
    if (contentEncoding.includes("gzip")) {
      shouldGunzip = false;
    }
    rawStream = Readable.from(readWebBody(response.body));
  } else {
    rawStream = createReadStream(source);
  }

  const gunzip = shouldGunzip ? createGunzip() : null;
  const lineStream = gunzip ? rawStream.pipe(gunzip) : rawStream;
  const rl = createInterface({ input: lineStream, crlfDelay: Infinity });

  // Track unexpected read/gunzip errors while suppressing abort noise after maxLines.
  let stoppedEarly = false;
  let streamError: unknown = null;
  const onStreamError = (err: unknown) => {
    if (!stoppedEarly && err && streamError === null) {
      streamError = err;
      rl.close();
    }
  };
  rawStream.on("error", onStreamError);
  gunzip?.on("error", onStreamError);

  let count = 0;
  try {
    for await (const line of rl) {
      count += 1;
      const keepGoing = onLine(line);
      if (
        keepGoing === false ||
        (maxLines !== undefined && count >= maxLines)
      ) {
        stoppedEarly = true;
        break;
      }
    }
  } catch (error) {
    if (!stoppedEarly) throw error;
  } finally {
    rl.close();
    if (stoppedEarly) {
      abortController?.abort();
      gunzip?.destroy();
      rawStream.destroy();
    }
  }
  if (!stoppedEarly && streamError !== null) {
    throw streamError;
  }
  return count;
}

/**
 * Streams a Common Crawl WebGraph release (vertices + edges + optional global
 * ranks) with bounded memory. Uses iterative PageRank when the slice fits
 * inside `maxVertices`/`maxEdges`, or multi-pass target extraction otherwise.
 */
export async function streamCommonCrawlWebGraph(
  options: StreamCommonCrawlOptions,
): Promise<StreamCommonCrawlResult> {
  const reverse = options.reverse ?? true;
  const observedAt = options.observedAt ?? new Date().toISOString();
  const limit = Math.min(Math.max(options.limit ?? 500, 1), 10_000);
  const maxVertices = Math.max(options.maxVertices ?? 250_000, 1);
  const maxEdges = Math.max(options.maxEdges ?? 500_000, 1);
  const normalizedTarget = normalizeTargetDomain(options.targetDomain);

  const retainedVertices = new Map<number, string>();
  const targetIds = new Set<number>();
  let boundedMode = false;

  const verticesScanned = await forEachLineStream(
    options.verticesSource,
    (line) => {
      const parsed = parseVertexLine(line, reverse);
      if (!parsed) return;
      const [id, domain] = parsed;
      if (normalizedTarget && domain === normalizedTarget) {
        targetIds.add(id);
      }
      if (!boundedMode) {
        if (retainedVertices.size < maxVertices) {
          retainedVertices.set(id, domain);
        } else {
          boundedMode = true;
        }
      }
    },
    { maxLines: options.maxVertexLines },
  );

  const fullSliceEdges: Array<[number, number]> = [];
  const boundedTargetEdges: Array<[number, number]> = [];
  const neededSourceIds = new Set<number>();
  let edgesMatched = 0;

  const edgesScanned = await forEachLineStream(
    options.edgesSource,
    (line) => {
      const parsed = parseEdgeLine(line);
      if (!parsed) return;
      const [fromId, toId] = parsed;
      const hitsTarget = normalizedTarget
        ? targetIds.has(toId)
        : retainedVertices.has(fromId) && retainedVertices.has(toId);

      if (!boundedMode) {
        if (retainedVertices.has(fromId) && retainedVertices.has(toId)) {
          if (fullSliceEdges.length < maxEdges) {
            fullSliceEdges.push([fromId, toId]);
            if (hitsTarget) edgesMatched += 1;
          } else {
            boundedMode = true;
          }
        }
      }

      if (hitsTarget && boundedTargetEdges.length < limit) {
        boundedTargetEdges.push([fromId, toId]);
        if (!retainedVertices.has(fromId)) neededSourceIds.add(fromId);
        if (!retainedVertices.has(toId)) neededSourceIds.add(toId);
      }
    },
    { maxLines: options.maxEdgeLines },
  );

  if (boundedMode && neededSourceIds.size > 0) {
    await forEachLineStream(
      options.verticesSource,
      (line) => {
        const parsed = parseVertexLine(line, reverse);
        if (!parsed) return;
        const [id, domain] = parsed;
        if (neededSourceIds.delete(id)) {
          retainedVertices.set(id, domain);
        }
        return neededSourceIds.size > 0;
      },
      { maxLines: options.maxVertexLines },
    );
  }

  const candidateEdges = boundedMode
    ? boundedTargetEdges
    : normalizedTarget
      ? boundedTargetEdges
      : fullSliceEdges;
  const pageRankScores =
    !boundedMode && fullSliceEdges.length > 0
      ? computePageRank(Array.from(retainedVertices.keys()), fullSliceEdges)
      : null;

  const seenEdges = new Set<string>();
  const edgeRecords: CommonCrawlEdgeRecord[] = [];
  const referencedDomains = new Set<string>();
  const domainScores = new Map<string, number | null>();

  for (const [fromId, toId] of candidateEdges) {
    const sourceDomain = retainedVertices.get(fromId);
    const targetDomain = retainedVertices.get(toId);
    if (!sourceDomain || !targetDomain) continue;
    if (normalizedTarget && targetDomain !== normalizedTarget) continue;
    const edgeKey = `${sourceDomain}->${targetDomain}`;
    if (seenEdges.has(edgeKey)) continue;
    seenEdges.add(edgeKey);
    referencedDomains.add(sourceDomain);
    referencedDomains.add(targetDomain);

    for (const [id, domain] of [
      [fromId, sourceDomain] as const,
      [toId, targetDomain] as const,
    ]) {
      const score = pageRankScores?.get(id)?.score ?? null;
      const prev = domainScores.get(domain);
      if (
        prev === undefined ||
        (score !== null && (prev === null || score > prev))
      ) {
        domainScores.set(domain, score);
      }
    }

    edgeRecords.push({
      id: `ble_${crypto.randomUUID()}`,
      organizationId: options.organizationId,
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

  let ranksScanned = 0;
  let globalMaxPrVal: number | null = null;
  let usedGlobalRanks = false;

  if (options.ranksSource && referencedDomains.size > 0) {
    const matchedPr = new Map<string, number>();
    ranksScanned = await forEachLineStream(
      options.ranksSource,
      (line) => {
        const parsed = parseRankLine(line, reverse);
        if (!parsed) return;
        if (globalMaxPrVal === null || parsed.prVal > globalMaxPrVal) {
          globalMaxPrVal = parsed.prVal;
        }
        if (referencedDomains.has(parsed.domain)) {
          matchedPr.set(parsed.domain, parsed.prVal);
          if (matchedPr.size === referencedDomains.size) return false;
        }
      },
      { maxLines: options.maxRankLines },
    );

    if (globalMaxPrVal !== null && matchedPr.size > 0) {
      usedGlobalRanks = true;
      // Keep every emitted score on the single global Common Crawl PageRank scale.
      for (const domain of referencedDomains) {
        const prVal = matchedPr.get(domain);
        domainScores.set(
          domain,
          prVal !== undefined
            ? scoreFromGlobalPageRank(prVal, globalMaxPrVal)
            : null,
        );
      }
    }
  }

  const sortedDomains = Array.from(referencedDomains).map(
    (domain) => [domain, domainScores.get(domain) ?? null] as const,
  );
  sortedDomains.sort(
    (a, b) => (b[1] ?? -1) - (a[1] ?? -1) || a[0].localeCompare(b[0]),
  );
  const domains: CommonCrawlDomainRecord[] = sortedDomains.map(
    ([domain, domainRating]) => ({
      id: `bld_${crypto.randomUUID()}`,
      organizationId: options.organizationId,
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
    transformationVersion: usedGlobalRanks
      ? CC_WEBGRAPH_RANKS_TRANSFORM_VERSION
      : boundedMode
        ? CC_WEBGRAPH_STREAM_SLICE_TRANSFORM_VERSION
        : CC_WEBGRAPH_TRANSFORM_VERSION,
    sourceId: CC_WEBGRAPH_SOURCE_ID,
    domains,
    edges: edgeRecords,
    stats: {
      verticesScanned,
      verticesRetained: retainedVertices.size,
      edgesScanned,
      edgesMatched: edgeRecords.length || edgesMatched,
      ranksScanned,
      boundedMode,
      globalMaxPrVal,
    },
  };
}
