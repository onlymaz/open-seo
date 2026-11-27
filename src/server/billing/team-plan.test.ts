import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { sort } from "remeda";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createTeamPlanCheckoutUrl,
  reconcileTeamPlanSeats,
  recordTeamTrialRedemption,
  scheduleTeamPlanSeatSync,
} from "./team-plan";

// Real SQL over every SQLite migration: the one-trial rule lives in the
// trial-redemption table and the seat count in the member table.
const state = vi.hoisted(() => ({ database: null as DatabaseSync | null }));
const billing = vi.hoisted(() => ({
  attach: vi.fn(),
  update: vi.fn(),
  customerHasPaidPlan: vi.fn(),
  getPaidPlanId: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/billing/autumn", () => ({
  autumn: { billing: { attach: billing.attach, update: billing.update } },
}));
vi.mock("@/server/billing/subscription", () => ({
  customerHasPaidPlan: billing.customerHasPaidPlan,
  getPaidPlanId: billing.getPaidPlanId,
}));
vi.mock("@/db", async () => {
  const db = drizzle(async (query, params, method) => {
    if (!state.database) throw new Error("Database not initialized");
    const statement = state.database.prepare(query);
    const values = params.map((value: unknown): SQLInputValue => {
      if (
        value === null ||
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "bigint"
      )
        return value;
      throw new Error("Unexpected SQL parameter");
    });
    if (method === "run") {
      statement.run(...values);
      return { rows: [] };
    }
    const rows = statement.all(...values).map((row) => Object.values(row));
    return { rows: method === "get" ? (rows[0] ?? []) : rows };
  });
  return { db };
});

const owner = (organizationId: string, userEmail: string) => ({
  organizationId,
  userEmail,
  role: "owner",
});
const checkout = (caller: ReturnType<typeof owner>) =>
  createTeamPlanCheckoutUrl(caller, {
    redirectTo: "/",
    origin: "https://app.example.com",
  });

beforeEach(() => {
  billing.attach.mockResolvedValue({ paymentUrl: "https://checkout.test" });
  billing.update.mockResolvedValue({});
  billing.customerHasPaidPlan.mockResolvedValue(false);
  billing.getPaidPlanId.mockResolvedValue("team-plan");

  state.database?.close();
  state.database = new DatabaseSync(":memory:");
  const migrations = sort(
    readdirSync("drizzle/sqlite").filter((name) => name.endsWith(".sql")),
    (a, b) => a.localeCompare(b),
  );
  for (const file of migrations) {
    state.database.exec(readFileSync(`drizzle/sqlite/${file}`, "utf8"));
  }
  state.database.exec(`
    INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES
      ('u1', 'A', 'a@example.com', 1, 0, 0),
      ('u2', 'B', 'b@example.com', 1, 0, 0),
      ('u3', 'C', 'c@example.com', 1, 0, 0);
    INSERT INTO organization (id, name, slug, created_at) VALUES
      ('org-a', 'A', 'a', 0), ('org-b', 'B', 'b', 0);
    INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES
      ('m1', 'org-a', 'u1', 'owner', 0),
      ('m2', 'org-a', 'u2', 'admin', 0),
      ('m3', 'org-a', 'u3', 'admin', 0),
      ('m4', 'org-b', 'u1', 'owner', 0);
  `);
});

describe("Team plan checkout", () => {
  it("bills one seat per member with a card-required one-month trial", async () => {
    const result = await checkout(owner("org-a", "a@example.com"));

    expect(result).toEqual({
      url: "https://checkout.test",
      trialOffered: true,
    });
    expect(billing.attach).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: "org-a",
        planId: "team-plan",
        featureQuantities: [
          { featureId: "seats", quantity: 3, adjustable: false },
        ],
        freeTrial: {
          durationLength: 1,
          durationType: "month",
          cardRequired: true,
          onEnd: "bill",
        },
      }),
    );
  });

  it("offers no second trial to the same inbox under another organization", async () => {
    await recordTeamTrialRedemption("org-a", "Jane.Doe+seo@googlemail.com");

    const result = await checkout(owner("org-b", "janedoe@gmail.com"));

    expect(result.trialOffered).toBe(false);
    expect(billing.attach).toHaveBeenCalledWith(
      expect.objectContaining({ freeTrial: null }),
    );
  });

  it("offers no second trial to an organization that already had one", async () => {
    await recordTeamTrialRedemption("org-b", null);

    const result = await checkout(owner("org-b", "someone-new@example.com"));

    expect(result.trialOffered).toBe(false);
  });

  it("refuses members without billing permission", async () => {
    await expect(
      checkout({ ...owner("org-a", "b@example.com"), role: "member" }),
    ).rejects.toThrow(/role does not allow/);
    expect(billing.attach).not.toHaveBeenCalled();
  });

  it("refuses a workspace that already pays", async () => {
    billing.customerHasPaidPlan.mockResolvedValue(true);

    await expect(checkout(owner("org-a", "a@example.com"))).rejects.toThrow(
      /already has a subscription/,
    );
  });
});

describe("Team plan seat sync", () => {
  it("sets the seat quantity to the current member count", async () => {
    state.database?.exec("DELETE FROM member WHERE id = 'm3'");

    await scheduleTeamPlanSeatSync("org-a");

    expect(billing.update).toHaveBeenCalledWith({
      customerId: "org-a",
      planId: "team-plan",
      featureQuantities: [{ featureId: "seats", quantity: 2 }],
    });
  });

  it("leaves organizations on other plans alone", async () => {
    billing.getPaidPlanId.mockResolvedValue("base-plan");

    await scheduleTeamPlanSeatSync("org-a");

    expect(billing.update).not.toHaveBeenCalled();
  });
});

describe("Team plan seat reconciliation", () => {
  it("re-syncs every Team workspace and keeps going past a failure", async () => {
    state.database?.exec(`
      INSERT INTO billing_customer_status (organization_id, paid_plan_id, customer_json, synced_at) VALUES
        ('org-a', 'team-plan', '{}', '2026-11-27'),
        ('org-b', 'team-plan', '{}', '2026-11-27');
    `);
    billing.update.mockRejectedValueOnce(new Error("Autumn down"));

    const result = await reconcileTeamPlanSeats();

    expect(result).toEqual({ checked: 2, updated: 1, failed: 1 });
    expect(billing.update).toHaveBeenCalledTimes(2);
  });
});
