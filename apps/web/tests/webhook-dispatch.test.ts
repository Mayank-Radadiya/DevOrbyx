import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { createHmac } from "node:crypto";
import { db } from "../src/db";
import {
  dispatchWebhookEvent,
  signPayload,
  WEBHOOK_SIGNATURE_HEADER,
} from "../src/lib/webhooks/dispatch";

type MockSelectChain = {
  from: () => { where: () => Promise<unknown[]> };
};

type MockInsertChain = {
  values: (vals: unknown) => Promise<unknown>;
};

type MockDbClient = {
  select: (...args: unknown[]) => MockSelectChain;
  insert: (table?: unknown) => MockInsertChain;
};

const dbMock = db as unknown as MockDbClient;

const testOrgId = "b1111111-1111-1111-1111-111111111111";
const webhookId = "e1111111-1111-1111-1111-111111111111";
const webhookSecret = "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2";

function makeWebhook(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: webhookId,
    orgId: testOrgId,
    url: "https://hooks.example.com/devorbit",
    secret: webhookSecret,
    events: ["guardrail.violation", "pr_review.completed"],
    isActive: true,
    createdAt: new Date("2026-01-01"),
    ...overrides,
  };
}

describe("Task 96: Outbound Webhook Dispatcher Suite", () => {
  let fetchSpy: ReturnType<typeof spyOn>;
  let selectSpy: ReturnType<typeof spyOn> | null = null;
  let insertSpy: ReturnType<typeof spyOn> | null = null;
  const insertedDeliveries: unknown[] = [];

  beforeEach(() => {
    insertedDeliveries.length = 0;
    fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("ok", { status: 200 }) as unknown as Response
    );
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    selectSpy?.mockRestore();
    insertSpy?.mockRestore();
    selectSpy = null;
    insertSpy = null;
  });

  function mockDbWithWebhooks(rows: unknown[]) {
    selectSpy = spyOn(dbMock, "select").mockImplementation((() => ({
      from: () => ({
        where: () => Promise.resolve(rows),
      }),
    })) as unknown as MockDbClient["select"]);
    insertSpy = spyOn(dbMock, "insert").mockImplementation(((table?: unknown) => {
      void table;
      return {
        values: async (vals: unknown) => {
          insertedDeliveries.push(vals);
          return [{ id: "delivery-id" }];
        },
      };
    }) as unknown as MockDbClient["insert"]);
  }

  describe("HMAC Signature Verification (The HMAC Verification Test)", () => {
    it("signs the exact serialized body and attaches X-DevOrbit-Signature header", async () => {
      mockDbWithWebhooks([makeWebhook()]);

      const payload = {
        repoId: "c1111111-1111-1111-1111-111111111111",
        pullRequestNumber: 42,
        severity: "critical",
        message: "Hardcoded secret detected in src/auth.ts",
      };

      await dispatchWebhookEvent({
        orgId: testOrgId,
        eventType: "guardrail.violation",
        payload,
      });

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];

      expect(url).toBe("https://hooks.example.com/devorbit");
      expect(init.method).toBe("POST");

      const rawBody = init.body as string;
      const expectedSignature = createHmac("sha256", webhookSecret).update(rawBody).digest("hex");

      const receivedHeader = (init.headers as Record<string, string>)[WEBHOOK_SIGNATURE_HEADER];
      expect(receivedHeader).toBe(`sha256=${expectedSignature}`);

      // Body envelope carries the event type and data payload
      const parsedBody = JSON.parse(rawBody);
      expect(parsedBody.event).toBe("guardrail.violation");
      expect(parsedBody.data).toEqual(payload);
    });

    it("computes signatures identically to a local reference implementation", () => {
      const body = JSON.stringify({ event: "pr_review.completed", data: { pr: 7 } });
      const expected = createHmac("sha256", webhookSecret).update(body).digest("hex");
      expect(signPayload(webhookSecret, body)).toBe(expected);
    });
  });

  describe("Subscription Filtering", () => {
    it("only dispatches to active webhooks subscribed to the event type", async () => {
      mockDbWithWebhooks([
        makeWebhook(),
        makeWebhook({
          id: "e2222222-2222-2222-2222-222222222222",
          events: ["pr_review.completed"], // not subscribed to guardrail.violation
        }),
      ]);

      const result = await dispatchWebhookEvent({
        orgId: testOrgId,
        eventType: "guardrail.violation",
        payload: { message: "violation" },
      });

      expect(result.matched).toBe(1);
      expect(result.delivered).toBe(1);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it("matches wildcards '*' to any dispatched event type", async () => {
      mockDbWithWebhooks([
        makeWebhook({
          id: "e3333333-3333-3333-3333-333333333333",
          events: ["*"], // Wildcard subscription
        }),
      ]);

      const result = await dispatchWebhookEvent({
        orgId: testOrgId,
        eventType: "custom.arbitrary_event",
        payload: { test: 123 },
      });

      expect(result.matched).toBe(1);
      expect(result.delivered).toBe(1);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it("matches event aliases (e.g. guardrail.violated to guardrail.violation, pr.reviewed to pr_review.completed)", async () => {
      mockDbWithWebhooks([
        makeWebhook({
          id: "e4444444-4444-4444-4444-444444444444",
          events: ["guardrail.violation"],
        }),
      ]);

      const result = await dispatchWebhookEvent({
        orgId: testOrgId,
        eventType: "guardrail.violated",
        payload: { rule: "no-secrets" },
      });

      expect(result.matched).toBe(1);
      expect(result.delivered).toBe(1);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it("does not call fetch when no webhooks match", async () => {
      mockDbWithWebhooks([]);

      const result = await dispatchWebhookEvent({
        orgId: testOrgId,
        eventType: "guardrail.violation",
        payload: {},
      });

      expect(result.matched).toBe(0);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(insertedDeliveries.length).toBe(0);
    });
  });

  describe("SSRF Protection", () => {
    const blockedUrls = [
      "http://localhost:8080/hook",
      "http://127.0.0.1/hook",
      "http://10.1.2.3/hook",
      "http://192.168.0.10/hook",
      "http://172.16.5.4/hook",
      "http://169.254.169.254/latest/meta-data/", // AWS metadata endpoint
      "file:///etc/passwd",
      "ftp://example.com/hook",
    ];

    for (const blocked of blockedUrls) {
      it(`refuses to fetch ${blocked}`, async () => {
        mockDbWithWebhooks([makeWebhook({ url: blocked })]);

        const result = await dispatchWebhookEvent({
          orgId: testOrgId,
          eventType: "guardrail.violation",
          payload: { message: "violation" },
        });

        expect(fetchSpy).not.toHaveBeenCalled();
        expect(result.failed).toBe(1);
        // Failure is still recorded for observability
        expect(insertedDeliveries.length).toBe(1);
      });
    }
  });

  describe("Delivery Observability & Edge Cases", () => {
    it("records successful deliveries with status code and response body", async () => {
      mockDbWithWebhooks([makeWebhook()]);
      fetchSpy.mockResolvedValueOnce(new Response("created", { status: 201 }));

      await dispatchWebhookEvent({
        orgId: testOrgId,
        eventType: "guardrail.violation",
        payload: { message: "violation" },
      });

      expect(insertedDeliveries.length).toBe(1);
      const delivery = insertedDeliveries[0] as Record<string, unknown>;
      expect(delivery.webhookId).toBe(webhookId);
      expect(delivery.eventType).toBe("guardrail.violation");
      expect(delivery.success).toBe(true);
      expect(delivery.statusCode).toBe(201);
      expect(delivery.responseBody).toBe("created");
    });

    it("records failed deliveries for non-2xx responses", async () => {
      mockDbWithWebhooks([makeWebhook()]);
      fetchSpy.mockResolvedValueOnce(new Response("gone", { status: 410 }));

      const result = await dispatchWebhookEvent({
        orgId: testOrgId,
        eventType: "guardrail.violation",
        payload: {},
      });

      expect(result.delivered).toBe(0);
      expect(result.failed).toBe(1);
      const delivery = insertedDeliveries[0] as Record<string, unknown>;
      expect(delivery.success).toBe(false);
      expect(delivery.statusCode).toBe(410);
    });

    it("records failures without throwing when fetch rejects (network error / timeout)", async () => {
      mockDbWithWebhooks([makeWebhook()]);
      fetchSpy.mockRejectedValueOnce(new Error("getaddrinfo ENOTFOUND"));

      const result = await dispatchWebhookEvent({
        orgId: testOrgId,
        eventType: "guardrail.violation",
        payload: {},
      });

      expect(result.delivered).toBe(0);
      expect(result.failed).toBe(1);
      const delivery = insertedDeliveries[0] as Record<string, unknown>;
      expect(delivery.success).toBe(false);
      expect(delivery.statusCode).toBeNull();
    });

    it("enforces a strict 5 second timeout on outbound requests", async () => {
      mockDbWithWebhooks([makeWebhook()]);

      await dispatchWebhookEvent({
        orgId: testOrgId,
        eventType: "guardrail.violation",
        payload: {},
      });

      const [, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
      expect(init.signal).toBeDefined();
    });

    it("skips oversized payloads exceeding 1MB instead of fetching", async () => {
      mockDbWithWebhooks([makeWebhook()]);

      const result = await dispatchWebhookEvent({
        orgId: testOrgId,
        eventType: "guardrail.violation",
        payload: { blob: "x".repeat(1024 * 1024 + 100) },
      });

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(result.failed).toBe(1);
    });
  });
});
