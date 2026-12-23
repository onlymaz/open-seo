import { describe, expect, it } from "vitest";
import {
  buildCommonCrawlImportRecords,
  CC_WEBGRAPH_SOURCE_ID,
  CC_WEBGRAPH_TRANSFORM_VERSION,
  computePageRank,
  parseEdgesText,
  parseVerticesText,
  reverseDomainName,
} from "./commonCrawlGraph";

describe("Common Crawl WebGraph parser and PageRank engine", () => {
  it("reverses Common Crawl domain notation accurately", () => {
    expect(reverseDomainName("com.example")).toBe("example.com");
    expect(reverseDomainName("com.github.gist.")).toBe("gist.github.com");
    expect(reverseDomainName("  ")).toBe("");
  });

  it("parses vertices and edges while skipping comments, blanks, and self-loops", () => {
    const vertices = parseVerticesText(
      "# comment\n0\tcom.alpha\n1\torg.beta\nbadline\n2\tcom.gamma\n",
    );
    expect(Array.from(vertices.entries())).toEqual([
      [0, "alpha.com"],
      [1, "beta.org"],
      [2, "gamma.com"],
    ]);

    const edges = parseEdgesText(
      "# edges\n0\t1\n1\t1\n2\t1\n-1\t0\nnotanumber\n",
    );
    expect(edges).toEqual([
      [0, 1],
      [2, 1],
    ]);
  });

  it("conserves probability mass with dangling nodes and ranks hubs above leaves", () => {
    const ranks = computePageRank(
      [0, 1, 2, 3],
      [
        [0, 1],
        [2, 1],
        [3, 1],
      ],
    );
    const totalMass = Array.from(ranks.values()).reduce(
      (sum, entry) => sum + entry.rank,
      0,
    );
    expect(totalMass).toBeCloseTo(1, 5);
    expect(ranks.get(1)?.score).toBe(100);
    expect(ranks.get(0)?.score).toBe(0);
    expect((ranks.get(1)?.rank ?? 0) > (ranks.get(0)?.rank ?? 0)).toBe(true);
  });

  it("handles uniform graphs without NaN or Infinity", () => {
    const ranks = computePageRank(
      [10, 20],
      [
        [10, 20],
        [20, 10],
      ],
    );
    expect(ranks.get(10)?.score).toBe(50);
    expect(ranks.get(20)?.score).toBe(50);
  });

  it("emits truthful provenance records with null rel/spam and target filtering", () => {
    const vertices = parseVerticesText(
      "0\tcom.alpha\n1\tcom.beta\n2\tcom.target\n",
    );
    const edges = parseEdgesText("0\t2\n1\t2\n0\t2\n0\t1\n");
    const bundle = buildCommonCrawlImportRecords({
      organizationId: "org-1",
      vertices,
      edges,
      targetDomain: "target.com",
      observedAt: "2026-12-23T00:00:00.000Z",
    });

    expect(bundle.sourceId).toBe(CC_WEBGRAPH_SOURCE_ID);
    expect(bundle.transformationVersion).toBe(CC_WEBGRAPH_TRANSFORM_VERSION);
    expect(bundle.edges).toHaveLength(2);
    expect(bundle.edges.every((e) => e.targetDomain === "target.com")).toBe(
      true,
    );
    expect(bundle.edges.every((e) => e.isDofollow === null)).toBe(true);
    expect(bundle.edges.every((e) => e.spamScore === null)).toBe(true);
    const domainNames = bundle.domains.map((d) => d.domain);
    domainNames.sort();
    expect(domainNames).toEqual(["alpha.com", "beta.com", "target.com"]);
    expect(bundle.domains[0]?.domain).toBe("target.com");
    expect(bundle.domains[0]?.domainRating).toBe(100);
  });
});
