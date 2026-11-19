/**
 * The slice promises two things that are easy to break silently: it sends no
 * external communication, and its core logic is testable without a runtime.
 *
 * This test reads the source of the pure core files and fails if one of them
 * grows a runtime dependency on email, billing, referrals, analytics, or an
 * outbound HTTP call. `runtime.ts` and `repository.ts` are the deliberate seams
 * to infrastructure and are excluded by design.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CORE_FILES = [
  "types.ts",
  "events.ts",
  "director.ts",
  "audit-specialist.ts",
  "quality.ts",
  "orchestrator.ts",
  "approval.ts",
  "index.ts",
];

const FORBIDDEN_SPECIFIERS = [
  "@/server/email",
  "@/server/billing",
  "@/server/referrals",
  "@/server/lib/posthog",
  "@/server/trustpilot",
  "@/server/lib/self-host-telemetry",
  "@/server/stripe-projects",
  "@/server/account-deletion",
];

const dir = join(process.cwd(), "src", "server", "agency");

function source(file: string): string {
  return readFileSync(join(dir, file), "utf8");
}

describe("agency slice boundaries", () => {
  it("has no runtime imports of communication, billing, or analytics modules", () => {
    for (const file of CORE_FILES) {
      const text = source(file);
      for (const specifier of FORBIDDEN_SPECIFIERS) {
        expect(
          text.includes(`from "${specifier}`),
          `${file} must not import ${specifier}`,
        ).toBe(false);
      }
    }
  });

  it("makes no outbound requests from the deterministic core", () => {
    for (const file of CORE_FILES) {
      const text = source(file);
      // `fetch(` and `fetch (` both count; nothing in the core should call out.
      expect(/\bfetch\s*\(/.test(text), `${file} must not call fetch`).toBe(
        false,
      );
    }
  });

  it("reads no environment variables in the core (no keys, no provider config)", () => {
    for (const file of CORE_FILES) {
      const text = source(file);
      expect(text.includes("process.env"), `${file} must not read env`).toBe(
        false,
      );
    }
  });

  it("keeps the only infrastructure imports in the two documented seams", () => {
    expect(source("runtime.ts")).toContain("@/server/features/audit");
    expect(source("repository.ts")).toContain('from "@/db"');
  });
});
