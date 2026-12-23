import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import {
  CC_WEBGRAPH_RANKS_TRANSFORM_VERSION,
  CC_WEBGRAPH_SOURCE_ID,
  CC_WEBGRAPH_STREAM_SLICE_TRANSFORM_VERSION,
  CC_WEBGRAPH_TRANSFORM_VERSION,
  parseRankLine,
  scoreFromGlobalPageRank,
} from "./commonCrawlGraph";
import {
  forEachLineStream,
  streamCommonCrawlWebGraph,
} from "./commonCrawlStream";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "cc-stream-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("Common Crawl streaming gzip importer", () => {
  it("parses real domain-ranks rows and scales global PageRank deterministically", () => {
    const parsed = parseRankLine(
      "1\t3.1320018E7\t1\t0.01612479863775056\tcom.googleapis\t5669",
    );
    expect(parsed).toEqual({
      domain: "googleapis.com",
      prPos: 1,
      prVal: 0.01612479863775056,
    });
    expect(parseRankLine("#harmonicc_pos\t#harmonicc_val")).toBeNull();
    expect(scoreFromGlobalPageRank(0.016, 0.016)).toBe(100);
    expect(scoreFromGlobalPageRank(1e-6, 0.016) ?? 0).toBeGreaterThan(40);
    expect(scoreFromGlobalPageRank(1e-6, 0.016) ?? 100).toBeLessThan(70);
    expect(scoreFromGlobalPageRank(0, 0.016)).toBeNull();
  });

  it("streams local .gz files and stops cleanly at maxLines", async () => {
    const dir = makeTempDir();
    const gzPath = join(dir, "vertices.txt.gz");
    writeFileSync(
      gzPath,
      gzipSync("0\tcom.alpha\n1\torg.beta\n2\tcom.gamma\n3\tcom.delta\n"),
    );

    const seen: string[] = [];
    const scanned = await forEachLineStream(
      gzPath,
      (line) => {
        seen.push(line);
      },
      { maxLines: 2 },
    );

    expect(scanned).toBe(2);
    expect(seen).toEqual(["0\tcom.alpha", "1\torg.beta"]);
  });

  it("computes full-slice PageRank from .gz inputs when within bounds", async () => {
    const dir = makeTempDir();
    const vPath = join(dir, "vertices.txt.gz");
    const ePath = join(dir, "edges.txt.gz");
    writeFileSync(
      vPath,
      gzipSync("0\tcom.alpha\t2\n1\torg.beta\t1\n2\tcom.target\t4\n"),
    );
    writeFileSync(ePath, gzipSync("0\t2\n1\t2\n0\t1\n"));

    const res = await streamCommonCrawlWebGraph({
      organizationId: "org_1",
      verticesSource: vPath,
      edgesSource: ePath,
      targetDomain: "target.com",
      observedAt: "2026-12-23T00:00:00.000Z",
    });

    expect(res.sourceId).toBe(CC_WEBGRAPH_SOURCE_ID);
    expect(res.transformationVersion).toBe(CC_WEBGRAPH_TRANSFORM_VERSION);
    expect(res.stats.boundedMode).toBe(false);
    expect(res.edges).toHaveLength(2);
    expect(
      res.edges.every((e) => e.isDofollow === null && e.spamScore === null),
    ).toBe(true);
    expect(res.domains[0]).toMatchObject({
      domain: "target.com",
      domainRating: 100,
    });
  });

  it("switches to multi-pass bounded mode and keeps domainRating null without ranks", async () => {
    const dir = makeTempDir();
    const vPath = join(dir, "vertices.txt.gz");
    const ePath = join(dir, "edges.txt.gz");
    writeFileSync(
      vPath,
      gzipSync(
        "0\tcom.alpha\t1\n1\tcom.beta\t1\n2\tcom.gamma\t1\n3\tcom.target\t1\n",
      ),
    );
    writeFileSync(ePath, gzipSync("0\t3\n2\t3\n0\t1\n"));

    const res = await streamCommonCrawlWebGraph({
      organizationId: "org_1",
      verticesSource: vPath,
      edgesSource: ePath,
      targetDomain: "target.com",
      maxVertices: 2,
      observedAt: "2026-12-23T00:00:00.000Z",
    });

    expect(res.transformationVersion).toBe(
      CC_WEBGRAPH_STREAM_SLICE_TRANSFORM_VERSION,
    );
    expect(res.stats.boundedMode).toBe(true);
    expect(res.edges).toHaveLength(2);
    const sources = res.edges.map((e) => e.sourceDomain);
    sources.sort();
    expect(sources).toEqual(["alpha.com", "gamma.com"]);
    expect(res.domains.every((d) => d.domainRating === null)).toBe(true);
  });

  it("applies global Common Crawl ranks when ranksSource is supplied", async () => {
    const dir = makeTempDir();
    const vPath = join(dir, "vertices.txt.gz");
    const ePath = join(dir, "edges.txt.gz");
    const rPath = join(dir, "ranks.txt.gz");
    writeFileSync(vPath, gzipSync("0\tcom.alpha\t1\n1\tcom.target\t1\n"));
    writeFileSync(ePath, gzipSync("0\t1\n"));
    writeFileSync(
      rPath,
      gzipSync(
        "#harmonicc_pos\t#harmonicc_val\t#pr_pos\t#pr_val\t#host_rev\t#n_hosts\n" +
          "1\t3.1E7\t1\t0.016\tcom.googleapis\t5000\n" +
          "2\t1.0E6\t200\t0.0001\tcom.target\t4\n" +
          "3\t5.0E5\t5000\t0.000001\tcom.alpha\t1\n",
      ),
    );

    const res = await streamCommonCrawlWebGraph({
      organizationId: "org_1",
      verticesSource: vPath,
      edgesSource: ePath,
      ranksSource: rPath,
      targetDomain: "target.com",
      maxVertices: 1,
    });

    expect(res.transformationVersion).toBe(CC_WEBGRAPH_RANKS_TRANSFORM_VERSION);
    expect(res.stats.globalMaxPrVal).toBe(0.016);
    const target = res.domains.find((d) => d.domain === "target.com");
    const alpha = res.domains.find((d) => d.domain === "alpha.com");
    expect((target?.domainRating ?? 0) > (alpha?.domainRating ?? 0)).toBe(true);
  });
});
