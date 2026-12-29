import { describe, expect, it, beforeEach, afterEach, spyOn } from "bun:test";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { POST as webhookPostHandler } from "../src/app/api/github/webhooks/route";
import * as webhookRouterModule from "../src/lib/webhook-router";
import {
  deriveWebhookDeliveryId,
  getWebhookDedupKey,
  isWebhookDeliveryProcessed,
  recordWebhookDelivery,
  tryAcquireWebhookDelivery,
  releaseWebhookDelivery,
  setWebhookDedupRedisClientForTesting,
  DEFAULT_WEBHOOK_DEDUP_TTL_SECONDS,
  type WebhookDedupRedisClient,
} from "../src/lib/webhook-dedup";

function createValidSignature(body: string, secret: string): string {
  const hmac = crypto.createHmac("sha256", secret);
  hmac.update(body, "utf-8");
  return `sha256=${hmac.digest("hex")}`;
}

function makeFakeRedis(): WebhookDedupRedisClient & {
  store: Map<string, string>;
  ttls: Map<string, number>;
  commands: string[];
  failNext: { get: boolean; set: boolean; del: boolean };
} {
  const store = new Map<string, string>();
  const ttls = new Map<string, number>();
  const commands: string[] = [];
  const failNext = { get: false, set: false, del: false };

  const guard = async <T>(cmd: keyof typeof failNext, value: () => T): Promise<T> => {
    commands.push(cmd.toUpperCase());
    if (failNext[cmd]) throw new Error(`Connection timeout on ${cmd}`);
    return value();
  };

  return {
    store,
    ttls,
    commands,
    failNext,
    async get(key: string) {
      return guard("get", () => store.get(key) ?? null);
    },
    async set(key: string, value: string, mode?: string, ttl?: number, flag?: string) {
      return guard("set", () => {
        if (flag === "NX" && store.has(key)) {
          return null;
        }
        store.set(key, value);
        if (mode === "EX" && typeof ttl === "number") {
          ttls.set(key, ttl);
        }
        return "OK";
      });
    },
    async del(...keys: string[]) {
      return guard("del", () => {
        let count = 0;
        for (const k of keys) {
          if (store.delete(k)) {
            ttls.delete(k);
            count++;
          }
        }
        return count;
      });
    },
  };
}

describe("Task 154: Webhook Deduplication Suite", () => {
  const originalEnvSecret = process.env.GITHUB_APP_WEBHOOK_SECRET;
  const testSecret = "webhook_dedup_secret_test_key_987654321";

  beforeEach(() => {
    process.env.GITHUB_APP_WEBHOOK_SECRET = testSecret;
    setWebhookDedupRedisClientForTesting(null);
  });

  afterEach(() => {
    process.env.GITHUB_APP_WEBHOOK_SECRET = originalEnvSecret;
    setWebhookDedupRedisClientForTesting(null);
  });

  describe("1. Key Derivation & Fallback Hash Logic", () => {
    it("extracts delivery ID from x-github-delivery header when present", () => {
      const deliveryId = deriveWebhookDeliveryId("delivery-abc-123", '{"action":"opened"}');
      expect(deliveryId).toBe("delivery-abc-123");
    });

    it("trims whitespace around x-github-delivery header", () => {
      const deliveryId = deriveWebhookDeliveryId("   deliv-trimmed-999   ", '{"action":"opened"}');
      expect(deliveryId).toBe("deliv-trimmed-999");
    });

    it("derives deterministic SHA-256 hash when header is missing, empty, or 'none'", () => {
      const rawBody = JSON.stringify({ action: "synchronize", pull_request: { number: 10 } });
      const expectedHash = `body_sha256_${crypto.createHash("sha256").update(rawBody).digest("hex")}`;

      expect(deriveWebhookDeliveryId(null, rawBody)).toBe(expectedHash);
      expect(deriveWebhookDeliveryId(undefined, rawBody)).toBe(expectedHash);
      expect(deriveWebhookDeliveryId("", rawBody)).toBe(expectedHash);
      expect(deriveWebhookDeliveryId("   ", rawBody)).toBe(expectedHash);
      expect(deriveWebhookDeliveryId("none", rawBody)).toBe(expectedHash);
    });

    it("generates distinct hashes for different payload bodies", () => {
      const hashA = deriveWebhookDeliveryId(null, '{"data":1}');
      const hashB = deriveWebhookDeliveryId(null, '{"data":2}');
      expect(hashA).not.toBe(hashB);
    });

    it("formats dedup key with standard prefix", () => {
      expect(getWebhookDedupKey("deliv-123")).toBe("webhook:delivery:deliv-123");
    });
  });

  describe("2. Deduplication Store Operations & Fail-Open Resilience", () => {
    it("returns false for unseen delivery ID", async () => {
      const redis = makeFakeRedis();
      setWebhookDedupRedisClientForTesting(redis);

      const isProcessed = await isWebhookDeliveryProcessed("new-delivery-001");
      expect(isProcessed).toBe(false);
    });

    it("records delivery ID with standard 24-hour TTL", async () => {
      const redis = makeFakeRedis();
      setWebhookDedupRedisClientForTesting(redis);

      await recordWebhookDelivery("deliv-ttl-test", 86400);

      expect(redis.store.has("webhook:delivery:deliv-ttl-test")).toBe(true);
      expect(redis.ttls.get("webhook:delivery:deliv-ttl-test")).toBe(86400);

      const isProcessed = await isWebhookDeliveryProcessed("deliv-ttl-test");
      expect(isProcessed).toBe(true);
    });

    it("uses DEFAULT_WEBHOOK_DEDUP_TTL_SECONDS by default", async () => {
      const redis = makeFakeRedis();
      setWebhookDedupRedisClientForTesting(redis);

      await recordWebhookDelivery("deliv-default-ttl");
      expect(redis.ttls.get("webhook:delivery:deliv-default-ttl")).toBe(
        DEFAULT_WEBHOOK_DEDUP_TTL_SECONDS
      );
    });

    it("tryAcquireWebhookDelivery atomically grants lock once and rejects subsequent attempts", async () => {
      const redis = makeFakeRedis();
      setWebhookDedupRedisClientForTesting(redis);

      const first = await tryAcquireWebhookDelivery("atomic-deliv-1");
      expect(first).toBe(true);

      const second = await tryAcquireWebhookDelivery("atomic-deliv-1");
      expect(second).toBe(false);
    });

    it("releaseWebhookDelivery deletes key from Redis", async () => {
      const redis = makeFakeRedis();
      setWebhookDedupRedisClientForTesting(redis);

      await tryAcquireWebhookDelivery("release-test-deliv");
      expect(await isWebhookDeliveryProcessed("release-test-deliv")).toBe(true);

      await releaseWebhookDelivery("release-test-deliv");
      expect(await isWebhookDeliveryProcessed("release-test-deliv")).toBe(false);
    });

    it("fails open gracefully when Redis GET errors (returns false)", async () => {
      const redis = makeFakeRedis();
      redis.failNext.get = true;
      setWebhookDedupRedisClientForTesting(redis);

      const res = await isWebhookDeliveryProcessed("failing-get-deliv");
      expect(res).toBe(false);
    });

    it("fails open gracefully when Redis SET errors in tryAcquireWebhookDelivery (returns true)", async () => {
      const redis = makeFakeRedis();
      redis.failNext.set = true;
      setWebhookDedupRedisClientForTesting(redis);

      const res = await tryAcquireWebhookDelivery("failing-set-deliv");
      expect(res).toBe(true);
    });

    it("swallows errors gracefully when Redis SET errors in recordWebhookDelivery", async () => {
      const redis = makeFakeRedis();
      redis.failNext.set = true;
      setWebhookDedupRedisClientForTesting(redis);

      await expect(recordWebhookDelivery("failing-record-deliv")).resolves.toBeUndefined();
    });
  });

  describe("3. Suggested Integration Test: The Re-delivery Test", () => {
    const dummyPayload = JSON.stringify({
      action: "opened",
      issue: {
        id: 505,
        number: 12,
        title: "Deduplication verification issue",
      },
    });

    it("processes the initial webhook delivery, stores ID in Redis, and skips the re-delivery without enqueueing", async () => {
      const redis = makeFakeRedis();
      setWebhookDedupRedisClientForTesting(redis);

      const processSpy = spyOn(webhookRouterModule, "processWebhookAsync").mockResolvedValue();
      const validSig = createValidSignature(dummyPayload, testSecret);
      const deliveryId = "test-123";

      const createRequest = () =>
        new NextRequest("http://localhost:3000/api/github/webhooks", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-hub-signature-256": validSig,
            "x-github-event": "issues",
            "x-github-delivery": deliveryId,
          },
          body: dummyPayload,
        });

      // 1. Initial delivery
      const res1 = await webhookPostHandler(createRequest());
      expect(res1.status).toBe(200);
      const data1 = await res1.json();
      expect(data1.status).toBe("enqueued");
      expect(processSpy).toHaveBeenCalledTimes(1);
      expect(processSpy).toHaveBeenCalledWith(
        "issues",
        expect.objectContaining({ action: "opened" }),
        deliveryId
      );

      // Verify delivery ID is recorded in Redis with TTL
      expect(redis.store.has(`webhook:delivery:${deliveryId}`)).toBe(true);
      expect(redis.ttls.get(`webhook:delivery:${deliveryId}`)).toBe(
        DEFAULT_WEBHOOK_DEDUP_TTL_SECONDS
      );

      // 2. Re-delivery with the exact same x-github-delivery header
      const res2 = await webhookPostHandler(createRequest());
      expect(res2.status).toBe(200);
      const data2 = await res2.json();
      expect(data2.status).toBe("duplicate");
      expect(data2.deliveryId).toBe(deliveryId);

      // Crucial assertion: job enqueue function is NOT called a second time
      expect(processSpy).toHaveBeenCalledTimes(1);

      processSpy.mockRestore();
    });

    it("authenticates before consulting delivery records", async () => {
      const redis = makeFakeRedis();
      setWebhookDedupRedisClientForTesting(redis);
      const get = spyOn(redis, "get");
      try {
        const res = await webhookPostHandler(
          new NextRequest("http://localhost/api/github/webhooks", {
            method: "POST",
            headers: { "x-github-delivery": "delivery-test", "x-hub-signature-256": "invalid" },
            body: dummyPayload,
          })
        );
        expect(res.status).toBe(401);
        expect(get).not.toHaveBeenCalled();
      } finally {
        get.mockRestore();
      }
    });

    it("deduplicates webhooks missing x-github-delivery header using body hash fallback", async () => {
      const redis = makeFakeRedis();
      setWebhookDedupRedisClientForTesting(redis);

      const processSpy = spyOn(webhookRouterModule, "processWebhookAsync").mockResolvedValue();
      const validSig = createValidSignature(dummyPayload, testSecret);

      const createRequestWithoutDeliveryHeader = () =>
        new NextRequest("http://localhost:3000/api/github/webhooks", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-hub-signature-256": validSig,
            "x-github-event": "issues",
          },
          body: dummyPayload,
        });

      // 1. First request without delivery header
      const res1 = await webhookPostHandler(createRequestWithoutDeliveryHeader());
      expect(res1.status).toBe(200);
      const data1 = await res1.json();
      expect(data1.status).toBe("enqueued");
      expect(processSpy).toHaveBeenCalledTimes(1);

      const expectedFallbackId = deriveWebhookDeliveryId(null, dummyPayload);
      expect(redis.store.has(`webhook:delivery:${expectedFallbackId}`)).toBe(true);

      // 2. Second request with identical body and missing delivery header
      const res2 = await webhookPostHandler(createRequestWithoutDeliveryHeader());
      expect(res2.status).toBe(200);
      const data2 = await res2.json();
      expect(data2.status).toBe("duplicate");
      expect(data2.deliveryId).toBe(expectedFallbackId);

      // Enqueue function is not called again
      expect(processSpy).toHaveBeenCalledTimes(1);

      processSpy.mockRestore();
    });

    it("handles concurrent simultaneous deliveries atomically without duplicate enqueue", async () => {
      const redis = makeFakeRedis();
      setWebhookDedupRedisClientForTesting(redis);

      const processSpy = spyOn(webhookRouterModule, "processWebhookAsync").mockResolvedValue();
      const validSig = createValidSignature(dummyPayload, testSecret);
      const deliveryId = "simultaneous-uuid-999";

      const makeReq = () =>
        new NextRequest("http://localhost:3000/api/github/webhooks", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-hub-signature-256": validSig,
            "x-github-event": "issues",
            "x-github-delivery": deliveryId,
          },
          body: dummyPayload,
        });

      // Fire 2 simultaneous requests
      const [resA, resB] = await Promise.all([
        webhookPostHandler(makeReq()),
        webhookPostHandler(makeReq()),
      ]);

      expect(resA.status).toBe(200);
      expect(resB.status).toBe(200);

      const [dataA, dataB] = await Promise.all([resA.json(), resB.json()]);
      const statuses = [dataA.status, dataB.status].sort();
      expect(statuses).toEqual(["duplicate", "enqueued"]);

      // Exactly one request enqueued background job
      expect(processSpy).toHaveBeenCalledTimes(1);

      processSpy.mockRestore();
    });

    it("fails open and processes webhook if Redis is unreachable", async () => {
      const redis = makeFakeRedis();
      redis.failNext.get = true;
      redis.failNext.set = true;
      setWebhookDedupRedisClientForTesting(redis);

      const processSpy = spyOn(webhookRouterModule, "processWebhookAsync").mockResolvedValue();
      const validSig = createValidSignature(dummyPayload, testSecret);

      const req = new NextRequest("http://localhost:3000/api/github/webhooks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-hub-signature-256": validSig,
          "x-github-event": "issues",
          "x-github-delivery": "redis-failing-delivery-1",
        },
        body: dummyPayload,
      });

      const res = await webhookPostHandler(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.status).toBe("enqueued");
      expect(processSpy).toHaveBeenCalledTimes(1);

      processSpy.mockRestore();
    });
  });
});
