import { beforeEach, expect, it, vi } from "vitest";

const workerEnv = vi.hoisted(() => ({
  AUTH_MODE: "password",
  PLATFORM_ADMIN_EMAILS: "",
}));
vi.mock("cloudflare:workers", () => ({ env: workerEnv }));

import { isPlatformSuperAdmin } from "./workspaceVault";

beforeEach(() => {
  workerEnv.AUTH_MODE = "password";
  workerEnv.PLATFORM_ADMIN_EMAILS = "";
});

it("isolates platform Super Admin permissions to founder or allowlisted emails", async () => {
  const getFounderUserId = vi.fn(async () => "user-founder-1");

  expect(
    await isPlatformSuperAdmin({
      userId: "user-founder-1",
      userEmail: "founder@agency.com",
      getFounderUserId,
    }),
  ).toBe(true);

  expect(
    await isPlatformSuperAdmin({
      userId: "user-client-2",
      userEmail: "client@tenant.com",
      getFounderUserId,
    }),
  ).toBe(false);

  workerEnv.PLATFORM_ADMIN_EMAILS = "boss@agency.com, ops@agency.com";
  expect(
    await isPlatformSuperAdmin({
      userId: "user-founder-1",
      userEmail: "founder@agency.com",
      getFounderUserId,
    }),
  ).toBe(false);
  expect(
    await isPlatformSuperAdmin({
      userId: "user-any",
      userEmail: "OPS@Agency.com",
      getFounderUserId,
    }),
  ).toBe(true);
});

it("gives the first account no admin rights on a public hosted deployment", async () => {
  workerEnv.AUTH_MODE = "hosted";

  expect(
    await isPlatformSuperAdmin({
      userId: "user-founder-1",
      userEmail: "first-signup@example.com",
      getFounderUserId: async () => "user-founder-1",
    }),
  ).toBe(false);
});
