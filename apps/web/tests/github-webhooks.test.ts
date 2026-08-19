import { describe, expect, it, beforeEach, afterEach, spyOn } from "bun:test";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { POST as webhookPostHandler } from "../src/app/api/github/webhooks/route";
import { verifyGitHubWebhookSignature } from "../src/lib/github";
import * as webhookRouterModule from "../src/lib/webhook-router";

function createValidSignature(body: string, secret: string): string {
  const hmac = crypto.createHmac("sha256", secret);
  hmac.update(body, "utf-8");
  return `sha256=${hmac.digest("hex")}`;
}

describe("Task 49: GitHub Webhook Receiver Route & Signature Verification Suite", () => {
  const originalEnvSecret = process.env.GITHUB_APP_WEBHOOK_SECRET;
  const testSecret = "super_secret_webhook_key_for_testing_123456789";

  beforeEach(() => {
    process.env.GITHUB_APP_WEBHOOK_SECRET = testSecret;
  });

  afterEach(() => {
    process.env.GITHUB_APP_WEBHOOK_SECRET = originalEnvSecret;
  });

  describe("Cryptographic Signature Verification (verifyGitHubWebhookSignature)", () => {
    const rawPayload = JSON.stringify({
      action: "opened",
      issue: { id: 101, title: "Bug in auth" },
    });

    it("accepts a mathematically valid HMAC-SHA256 signature", () => {
      const validSig = createValidSignature(rawPayload, testSecret);
      const isValid = verifyGitHubWebhookSignature(rawPayload, validSig, testSecret);
      expect(isValid).toBe(true);
    });

    it("rejects an HMAC signature generated with a different secret", () => {
      const wrongSig = createValidSignature(rawPayload, "completely_wrong_secret");
      const isValid = verifyGitHubWebhookSignature(rawPayload, wrongSig, testSecret);
      expect(isValid).toBe(false);
    });

    it("rejects a mutated raw payload (The 1-Character Tamper Test)", () => {
      const validSig = createValidSignature(rawPayload, testSecret);
      const tamperedPayload = rawPayload.replace("Bug", "Fix");
      const isValid = verifyGitHubWebhookSignature(tamperedPayload, validSig, testSecret);
      expect(isValid).toBe(false);
    });

    it("rejects missing, empty, or undefined signature headers", () => {
      expect(verifyGitHubWebhookSignature(rawPayload, null, testSecret)).toBe(false);
      expect(verifyGitHubWebhookSignature(rawPayload, undefined, testSecret)).toBe(false);
      expect(verifyGitHubWebhookSignature(rawPayload, "", testSecret)).toBe(false);
    });

    it("rejects malformed signature headers missing the sha256= prefix", () => {
      const rawHex = crypto.createHmac("sha256", testSecret).update(rawPayload).digest("hex");
      expect(verifyGitHubWebhookSignature(rawPayload, rawHex, testSecret)).toBe(false);
      expect(verifyGitHubWebhookSignature(rawPayload, `sha1=${rawHex}`, testSecret)).toBe(false);
    });

    it("safely handles signature buffer length mismatches without throwing", () => {
      expect(verifyGitHubWebhookSignature(rawPayload, "sha256=tooshort", testSecret)).toBe(false);
      expect(
        verifyGitHubWebhookSignature(rawPayload, `sha256=${"a".repeat(128)}`, testSecret)
      ).toBe(false);
    });
  });

  describe("POST /api/github/webhooks Route Handler", () => {
    const dummyPayload = JSON.stringify({
      action: "opened",
      pull_request: {
        id: 999,
        number: 42,
        title: "feat: add new ingestion pipeline",
      },
    });

    it("The HMAC Verification Test: returns 200 OK instantly on valid signature and rejects on 1-char mutation", async () => {
      const validSignature = createValidSignature(dummyPayload, testSecret);

      // 1. Valid signature -> 200 OK
      const validReq = new NextRequest("http://localhost:3000/api/github/webhooks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-hub-signature-256": validSignature,
          "x-github-event": "pull_request",
          "x-github-delivery": "delivery-uuid-111",
        },
        body: dummyPayload,
      });

      const validRes = await webhookPostHandler(validReq);
      expect(validRes.status).toBe(200);
      const validData = await validRes.json();
      expect(validData).toEqual({
        received: true,
        event: "pull_request",
        status: "enqueued",
      });

      // 2. Tampered payload -> 401 Unauthorized
      const tamperedPayload = dummyPayload.replace("pipeline", "system__");
      const tamperedReq = new NextRequest("http://localhost:3000/api/github/webhooks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-hub-signature-256": validSignature,
          "x-github-event": "pull_request",
        },
        body: tamperedPayload,
      });

      const tamperedRes = await webhookPostHandler(tamperedReq);
      expect(tamperedRes.status).toBe(401);
      const tamperedData = await tamperedRes.json();
      expect(tamperedData.error).toContain("Invalid webhook cryptographic signature");
    });

    it("returns 401 Unauthorized when x-hub-signature-256 header is missing", async () => {
      const req = new NextRequest("http://localhost:3000/api/github/webhooks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-github-event": "push",
        },
        body: dummyPayload,
      });

      const res = await webhookPostHandler(req);
      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toContain("Missing x-hub-signature-256 header");
    });

    it("returns 401 Unauthorized when GITHUB_APP_WEBHOOK_SECRET is not configured", async () => {
      delete process.env.GITHUB_APP_WEBHOOK_SECRET;

      const req = new NextRequest("http://localhost:3000/api/github/webhooks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-hub-signature-256": "sha256=dummy_sig",
          "x-github-event": "push",
        },
        body: dummyPayload,
      });

      const res = await webhookPostHandler(req);
      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toContain("Webhook secret not configured");
    });

    it("asynchronously dispatches the event payload to processWebhookAsync", async () => {
      const processSpy = spyOn(webhookRouterModule, "processWebhookAsync").mockResolvedValue();
      const validSignature = createValidSignature(dummyPayload, testSecret);

      const req = new NextRequest("http://localhost:3000/api/github/webhooks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-hub-signature-256": validSignature,
          "x-github-event": "pull_request",
          "x-github-delivery": "deliv-777",
        },
        body: dummyPayload,
      });

      const res = await webhookPostHandler(req);
      expect(res.status).toBe(200);

      // Verify the async processor was dispatched with correct parsed arguments
      expect(processSpy).toHaveBeenCalledWith(
        "pull_request",
        expect.objectContaining({ action: "opened" }),
        "deliv-777"
      );

      processSpy.mockRestore();
    });
  });
});
