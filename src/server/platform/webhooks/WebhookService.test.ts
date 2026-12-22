import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type * as WebhookModule from "./WebhookService";

vi.mock("cloudflare:workers", () => ({
  env: {
    DATABASE_PROVIDER: "d1",
    AUTH_MODE: "password",
    STORAGE_SECRET_KEY: "webhook-test-secret-minimum-32-chars!!",
  },
}));

let client: Client;
let WebhookService: typeof WebhookModule.WebhookService;
let signWebhookPayload: typeof WebhookModule.signWebhookPayload;

beforeAll(async () => {
  client = createClient({ url: "file::memory:" });
  const testDb = drizzle(client);
  vi.doMock("@/db", () => ({ db: testDb }));
  vi.doMock("@/db/d1/client", () => ({ d1Db: testDb }));
  vi.doMock("@/db/pg/client", () => ({ pgDb: null }));

  await client.executeMultiple(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE organization (id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE webhook_endpoints (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE, url TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', events_json TEXT NOT NULL DEFAULT '[]', secret_ciphertext TEXT NOT NULL, previous_secret_ciphertext TEXT, previous_secret_expires_at TEXT, enabled INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE webhook_deliveries (id TEXT PRIMARY KEY, endpoint_id TEXT NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE, organization_id TEXT NOT NULL, event_type TEXT NOT NULL, payload_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', attempt_count INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 5, next_attempt_at TEXT NOT NULL, last_http_status INTEGER, last_error TEXT, delivered_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  `);

  ({ WebhookService, signWebhookPayload } = await import("./WebhookService"));
});

afterAll(() => {
  client.close();
});

beforeEach(async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({ Status: 0, Answer: [{ type: 1, data: "93.184.216.34" }] }),
  );
  await client.executeMultiple(`
    DELETE FROM webhook_deliveries;
    DELETE FROM webhook_endpoints;
    DELETE FROM organization;
    INSERT INTO organization (id, name, slug, created_at) VALUES ('org-a', 'Org A', 'org-a', 1);
  `);
});

describe("WebhookService", () => {
  it("signs outbound webhooks with overlap rotation, blocks SSRF, records lastHttpStatus, and DLQs exhausted retries", async () => {
    await expect(
      WebhookService.createEndpoint({
        organizationId: "org-a",
        url: "https://169.254.169.254/hook",
        events: ["task.succeeded"],
      }),
    ).rejects.toMatchObject({ code: "CRAWL_TARGET_BLOCKED" });

    const created = await WebhookService.createEndpoint({
      organizationId: "org-a",
      url: "https://hooks.example.org/openseo",
      events: ["task.succeeded"],
    });
    const rotated = await WebhookService.rotateSecret(
      created.endpoint.id,
      "org-a",
      24,
    );
    await WebhookService.enqueueEvent({
      organizationId: "org-a",
      eventType: "task.succeeded",
      data: { task_id: "tsk_1" },
    });

    const deliveredHeaders: Headers[] = [];
    const deliveredBodies: string[] = [];
    const fetchMock = vi.fn(
      async (_url: string | URL | Request, init?: RequestInit) => {
        deliveredHeaders.push(new Headers(init?.headers));
        expect(init?.redirect).toBe("manual");
        deliveredBodies.push(typeof init?.body === "string" ? init.body : "");
        return new Response("ok", { status: 200 });
      },
    );

    const stats = await WebhookService.dispatchDueDeliveries({
      fetchImpl: fetchMock,
    });
    expect(stats).toEqual({ delivered: 1, retried: 0, dlq: 0 });
    const sigHeader = deliveredHeaders[0]?.get("x-signature") ?? "";
    const ts = Number(deliveredHeaders[0]?.get("x-timestamp"));
    const oldSig = await signWebhookPayload({
      secret: created.signingSecret,
      timestampSeconds: ts,
      payload: deliveredBodies[0] ?? "",
    });
    const newSig = await signWebhookPayload({
      secret: rotated.signingSecret,
      timestampSeconds: ts,
      payload: deliveredBodies[0] ?? "",
    });
    expect(sigHeader).toContain(`v1=${oldSig}`);
    expect(sigHeader).toContain(`v1=${newSig}`);

    // Exhausted retries move delivery to DLQ and persist lastHttpStatus.
    await WebhookService.enqueueEvent({
      organizationId: "org-a",
      eventType: "task.succeeded",
      data: { task_id: "tsk_2" },
    });
    await client.execute(
      "UPDATE webhook_deliveries SET attempt_count = 4 WHERE status = 'pending'",
    );
    const dlqStats = await WebhookService.dispatchDueDeliveries({
      fetchImpl: async () => new Response("nope", { status: 500 }),
    });
    expect(dlqStats.dlq).toBe(1);
    const dlq = await WebhookService.listDlq();
    expect(dlq).toHaveLength(1);
    expect(dlq[0]?.lastHttpStatus).toBe(500);
  });
});
