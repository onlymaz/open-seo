import { describe, expect, it } from "vitest";
import { gscPropertyMatchesDomain } from "./gscPropertyMatch";

describe("gscPropertyMatchesDomain", () => {
  it("flags a property for a different website", () => {
    expect(
      gscPropertyMatchesDomain(
        "https://text-humanize.com/",
        "rasoi-restaurant.at",
      ),
    ).toBe(false);
    expect(
      gscPropertyMatchesDomain(
        "sc-domain:text-humanize.com",
        "rasoi-restaurant.at",
      ),
    ).toBe(false);
  });

  it("accepts the same site across www, scheme and subdomains", () => {
    expect(
      gscPropertyMatchesDomain("https://www.example.com/", "example.com"),
    ).toBe(true);
    expect(
      gscPropertyMatchesDomain("sc-domain:example.com", "shop.example.com"),
    ).toBe(true);
    expect(
      gscPropertyMatchesDomain("https://blog.example.com/", "example.com"),
    ).toBe(true);
  });

  it("gives no warning when the project has no domain", () => {
    expect(gscPropertyMatchesDomain("https://example.com/", null)).toBe(true);
  });
});
