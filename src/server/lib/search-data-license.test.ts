import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: {} as Record<string, string | undefined>,
  policy: vi.fn(
    async (): Promise<{
      planId?: string;
      encryptedDataforseoKey?: string;
    }> => ({}),
  ),
}));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: async (name: string) => mocks.env[name],
}));
vi.mock("@/server/portal/workspaceVault", () => ({
  getWorkspacePlanPolicy: mocks.policy,
}));

import { assertSearchDataAllowedOverMcp } from "./search-data-license";

const search = () =>
  assertSearchDataAllowedOverMcp("get_serp_results", "org-a");

beforeEach(() => {
  mocks.env = { AUTH_MODE: "password" };
  mocks.policy.mockResolvedValue({ planId: "starter" });
});

it("refuses the operator's search data to a customer's AI tool", async () => {
  await expect(search()).rejects.toMatchObject({ code: "FORBIDDEN" });
  mocks.env.AUTH_MODE = "hosted";
  await expect(search()).rejects.toMatchObject({ code: "FORBIDDEN" });
});

it("allows the customer's own data, their own key, the operator, and a license", async () => {
  await assertSearchDataAllowedOverMcp("get_audit_issues", "org-a");

  mocks.policy.mockResolvedValue({
    planId: "starter",
    encryptedDataforseoKey: "sealed",
  });
  await search();

  mocks.policy.mockResolvedValue({});
  await search();

  mocks.policy.mockResolvedValue({ planId: "starter" });
  mocks.env.ENABLE_VENDOR_V1_API = "true";
  await search();
});
