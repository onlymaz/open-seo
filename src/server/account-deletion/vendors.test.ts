import { beforeEach, expect, it, vi } from "vitest";
import { deletePostHogPerson } from "./vendors";

const env = vi.hoisted(() => ({ values: {} as Record<string, string> }));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: vi.fn(async (name: string) => env.values[name]),
  getRequiredEnvValue: vi.fn(async (name: string) => {
    const value = env.values[name];
    if (!value) throw new Error(`Missing ${name}`);
    return value;
  }),
}));

beforeEach(() => {
  env.values = {};
});

it("lets a deployment without analytics erase accounts", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch");

  await expect(deletePostHogPerson("user-1")).resolves.toBeUndefined();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("fails the erasure when analytics is on but the deletion key is missing", async () => {
  env.values = {
    POSTHOG_PUBLIC_KEY: "phc_test",
    POSTHOG_HOST: "https://eu.i.posthog.com",
    POSTHOG_PROJECT_ID: "1",
  };

  await expect(deletePostHogPerson("user-1")).rejects.toThrow(
    /POSTHOG_ACCOUNT_DELETION_API_KEY/,
  );
});
