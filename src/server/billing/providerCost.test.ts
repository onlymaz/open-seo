import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  hosted: vi.fn(async () => false),
  policy: vi.fn(async (): Promise<{ encryptedDataforseoKey?: string }> => ({})),
  record: vi.fn(async (_usage: unknown) => undefined),
}));
vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: mocks.hosted,
}));
vi.mock("@/server/portal/workspaceVault", () => ({
  getWorkspacePlanPolicy: mocks.policy,
}));
vi.mock("@/server/platform/billing/PaymentEventsService", () => ({
  PaymentEventsService: { recordProviderUsage: mocks.record },
}));

import { recordDataforseoCost } from "./providerCost";

const billing = { costUsd: 0.0205, path: ["v3", "backlinks", "summary"] };

describe("recordDataforseoCost", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hosted.mockResolvedValue(false);
    mocks.policy.mockResolvedValue({});
  });

  it("stores the provider's price in millionths of a dollar", async () => {
    await recordDataforseoCost("org-a", billing);
    expect(mocks.record).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: "org-a",
        endpoint: "/v3/backlinks/summary",
        providerId: "dataforseo",
        providerCostUsdMicros: 20_500,
      }),
    );
  });

  it("skips free calls and customers who pay the provider themselves", async () => {
    await recordDataforseoCost("org-a", { ...billing, costUsd: 0 });
    mocks.policy.mockResolvedValue({ encryptedDataforseoKey: "sealed" });
    await recordDataforseoCost("org-a", billing);
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it("never fails the lookup the customer already has", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.record.mockRejectedValueOnce(new Error("database down"));
    await expect(recordDataforseoCost("org-a", billing)).resolves.toBe(
      undefined,
    );
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
