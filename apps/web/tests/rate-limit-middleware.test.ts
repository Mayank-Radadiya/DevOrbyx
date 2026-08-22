import { describe, expect, it, beforeEach } from "bun:test";
import { NextRequest } from "next/server";
import { proxy, middleware } from "../src/proxy";
import { resetRateLimitStore } from "../src/lib/rate-limit";

describe("Task 93: Rate Limit Middleware Interceptor & Burst Testing", () => {
  beforeEach(() => {
    resetRateLimitStore();
  });

  describe("The Burst Test (Acceptance Criteria)", () => {
    it("fires 100 requests in rapid succession to a protected general endpoint: first 60 succeed, subsequent 40 return 429", async () => {
      const clientIp = "198.51.100.99";
      let successCount = 0;
      let rateLimitedCount = 0;
      let lastRateLimitResponse: Response | null = null;

      for (let i = 0; i < 100; i++) {
        const req = new NextRequest("http://localhost:3000/api/chat", {
          headers: {
            "x-forwarded-for": clientIp,
            accept: "application/json",
          },
        });

        const res = await proxy(req);

        if (res.status === 200) {
          successCount++;
        } else if (res.status === 429) {
          rateLimitedCount++;
          lastRateLimitResponse = res;
        }
      }

      expect(successCount).toBe(60);
      expect(rateLimitedCount).toBe(40);
      expect(lastRateLimitResponse).not.toBeNull();

      if (lastRateLimitResponse) {
        expect(lastRateLimitResponse.headers.get("Retry-After")).toBeDefined();
        expect(lastRateLimitResponse.headers.get("X-RateLimit-Limit")).toBe("60");
        expect(lastRateLimitResponse.headers.get("X-RateLimit-Remaining")).toBe("0");
        expect(lastRateLimitResponse.headers.get("X-RateLimit-Reset")).toBeDefined();

        const json = await lastRateLimitResponse.json();
        expect(json.error).toBe("Too Many Requests");
        expect(json.retryAfter).toBeGreaterThanOrEqual(1);
      }
    });

    it("enforces Sensitive Tier limit (5 req/min) on sensitive actions like pull review", async () => {
      const clientIp = "198.51.100.105";
      let successCount = 0;
      let rateLimitedCount = 0;

      for (let i = 0; i < 10; i++) {
        const req = new NextRequest("http://localhost:3000/api/internal/github/pulls/review", {
          method: "POST",
          headers: {
            "x-forwarded-for": clientIp,
            accept: "application/json",
          },
        });

        const res = await middleware(req);

        if (res.status === 200) {
          successCount++;
        } else if (res.status === 429) {
          rateLimitedCount++;
        }
      }

      expect(successCount).toBe(5);
      expect(rateLimitedCount).toBe(5);
    });

    it("enforces Sensitive Tier limit on billing checkout mutations", async () => {
      const clientIp = "198.51.100.110";
      let successCount = 0;
      let rateLimitedCount = 0;

      for (let i = 0; i < 8; i++) {
        const req = new NextRequest(
          "http://localhost:3000/api/orgs/11111111-1111-1111-1111-111111111111/billing/checkout",
          {
            method: "POST",
            headers: {
              "x-forwarded-for": clientIp,
              accept: "application/json",
            },
          }
        );

        const res = await proxy(req);

        if (res.status === 200) {
          successCount++;
        } else if (res.status === 429) {
          rateLimitedCount++;
        }
      }

      expect(successCount).toBe(5);
      expect(rateLimitedCount).toBe(3);
    });
  });

  describe("Browser Page Rewrite Behavior (UI Handling for Human Users)", () => {
    it("rewrites browser navigation requests to /too-many-requests route with 429 status when limit is exceeded", async () => {
      const clientIp = "198.51.100.120";

      // Exhaust 60 requests
      for (let i = 0; i < 60; i++) {
        const req = new NextRequest("http://localhost:3000/pricing", {
          headers: {
            "x-forwarded-for": clientIp,
            accept: "text/html,application/xhtml+xml",
          },
        });
        await proxy(req);
      }

      // 61st request should rewrite to /too-many-requests with 429 status
      const humanReq = new NextRequest("http://localhost:3000/pricing", {
        headers: {
          "x-forwarded-for": clientIp,
          accept: "text/html,application/xhtml+xml",
        },
      });

      const res = await proxy(humanReq);
      expect(res.status).toBe(429);

      // Check rewrite target header / URL
      const rewriteUrl = res.headers.get("x-middleware-rewrite");
      expect(rewriteUrl).toBeDefined();
      expect(rewriteUrl).toContain("/too-many-requests");
      expect(rewriteUrl).toContain("retryAfter=");

      expect(res.headers.get("Retry-After")).toBeDefined();
      expect(res.headers.get("X-RateLimit-Limit")).toBe("60");
    });
  });

  describe("Webhook & Internal Whitelisting", () => {
    it("never rate limits GitHub webhook callbacks even under heavy burst (100+ requests)", async () => {
      const clientIp = "198.51.100.200";
      let blockedCount = 0;

      for (let i = 0; i < 120; i++) {
        const req = new NextRequest("http://localhost:3000/api/github/webhooks", {
          method: "POST",
          headers: {
            "x-forwarded-for": clientIp,
          },
        });
        const res = await proxy(req);
        if (res.status === 429) blockedCount++;
      }

      expect(blockedCount).toBe(0);
    });

    it("never rate limits Stripe webhook callbacks", async () => {
      const clientIp = "198.51.100.201";
      let blockedCount = 0;

      for (let i = 0; i < 70; i++) {
        const req = new NextRequest("http://localhost:3000/api/stripe/webhook", {
          method: "POST",
          headers: {
            "x-forwarded-for": clientIp,
          },
        });
        const res = await proxy(req);
        if (res.status === 429) blockedCount++;
      }

      expect(blockedCount).toBe(0);
    });

    it("never rate limits internal loopback / private IP requests", async () => {
      let blockedCount = 0;

      for (let i = 0; i < 100; i++) {
        const req = new NextRequest("http://localhost:3000/api/chat", {
          headers: {
            "x-forwarded-for": "127.0.0.1",
          },
        });
        const res = await proxy(req);
        if (res.status === 429) blockedCount++;
      }

      expect(blockedCount).toBe(0);
    });
  });

  describe("User Isolation (Bypass Prevention)", () => {
    it("tracks rate limits per authenticated user ID independently even from the same shared IP", async () => {
      const sharedIp = "198.51.100.250";

      // User A exhausts their 60 requests
      for (let i = 0; i < 60; i++) {
        const reqUserA = new NextRequest("http://localhost:3000/api/chat", {
          headers: {
            "x-user-id": "user-aaa",
            "x-forwarded-for": sharedIp,
            accept: "application/json",
          },
        });
        await proxy(reqUserA);
      }

      // User A's 61st request is blocked
      const userABlocked = await proxy(
        new NextRequest("http://localhost:3000/api/chat", {
          headers: {
            "x-user-id": "user-aaa",
            "x-forwarded-for": sharedIp,
            accept: "application/json",
          },
        })
      );
      expect(userABlocked.status).toBe(429);

      // User B on the same IP is NOT blocked
      const userBAllowed = await proxy(
        new NextRequest("http://localhost:3000/api/chat", {
          headers: {
            "x-user-id": "user-bbb",
            "x-forwarded-for": sharedIp,
            accept: "application/json",
          },
        })
      );
      expect(userBAllowed.status).toBe(200);
    });
  });
});
