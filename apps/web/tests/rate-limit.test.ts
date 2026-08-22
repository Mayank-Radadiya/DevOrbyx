import { describe, expect, it, beforeEach } from "bun:test";
import { NextRequest } from "next/server";
import {
  checkRateLimit,
  rateLimit,
  isInternalIp,
  isRateLimitExempt,
  getRateLimitTier,
  getRateLimitIdentifier,
  extractClientIp,
  resetRateLimitStore,
  RATE_LIMIT_TIERS,
  setRedisClientForTesting,
} from "../src/lib/rate-limit";

describe("Task 93: Rate Limiter Token-Bucket Algorithm & Tiers", () => {
  beforeEach(() => {
    resetRateLimitStore();
  });

  describe("Pure Token Bucket Algorithm", () => {
    it("allows requests up to the tier capacity and consumes 1 token per request", async () => {
      const id = "test-user-1";
      const config = { capacity: 3, refillRate: 1, windowSeconds: 3 };

      const res1 = await checkRateLimit(id, config);
      expect(res1.allowed).toBe(true);
      expect(res1.remaining).toBe(2);
      expect(res1.retryAfter).toBe(0);

      const res2 = await checkRateLimit(id, config);
      expect(res2.allowed).toBe(true);
      expect(res2.remaining).toBe(1);

      const res3 = await checkRateLimit(id, config);
      expect(res3.allowed).toBe(true);
      expect(res3.remaining).toBe(0);

      // 4th request exceeds capacity
      const res4 = await checkRateLimit(id, config);
      expect(res4.allowed).toBe(false);
      expect(res4.remaining).toBe(0);
      expect(res4.retryAfter).toBeGreaterThanOrEqual(1);
    });

    it("correctly refills tokens over time according to refillRate", async () => {
      const id = "test-refill-user";
      const config = { capacity: 10, refillRate: 2, windowSeconds: 5 }; // 2 tokens per second
      const startTime = 1000000;

      // Consume all 10 tokens at T = 0
      for (let i = 0; i < 10; i++) {
        await checkRateLimit(id, config, { now: startTime });
      }

      const blocked = await checkRateLimit(id, config, { now: startTime });
      expect(blocked.allowed).toBe(false);

      // Advance time by 2 seconds -> should have refilled 4 tokens
      const at2s = await checkRateLimit(id, config, { now: startTime + 2000 });
      expect(at2s.allowed).toBe(true);
      // 4 refilled - 1 consumed = 3 remaining
      expect(at2s.remaining).toBe(3);

      // Advance time by 10 seconds -> should cap at max capacity (10 tokens)
      const at10s = await checkRateLimit(id, config, { now: startTime + 12000 });
      expect(at10s.allowed).toBe(true);
      expect(at10s.remaining).toBe(9); // 10 capacity - 1 consumed
    });

    it("calculates accurate retryAfter seconds when rate limit is exceeded", async () => {
      const id = "test-retry-after";
      const config = { capacity: 2, refillRate: 0.5, windowSeconds: 4 }; // 1 token every 2 seconds
      const startTime = 5000000;

      await checkRateLimit(id, config, { now: startTime });
      await checkRateLimit(id, config, { now: startTime });

      const exceeded = await checkRateLimit(id, config, { now: startTime });
      expect(exceeded.allowed).toBe(false);
      // (1 - 0) / 0.5 = 2 seconds
      expect(exceeded.retryAfter).toBe(2);
    });
  });

  describe("Configured Tiers", () => {
    it("enforces General Tier (60 requests per minute)", async () => {
      const id = "general-client-ip";
      const startTime = 100000;

      // 60 requests should pass
      for (let i = 0; i < 60; i++) {
        const res = await checkRateLimit(id, "general", { now: startTime });
        expect(res.allowed).toBe(true);
        expect(res.limit).toBe(RATE_LIMIT_TIERS.general.capacity);
      }

      // 61st request should be blocked
      const blocked = await checkRateLimit(id, "general", { now: startTime });
      expect(blocked.allowed).toBe(false);
      expect(blocked.retryAfter).toBeGreaterThanOrEqual(1);
    });

    it("enforces Sensitive Tier (5 requests per minute for expensive actions)", async () => {
      const id = "sensitive-client-ip";
      const startTime = 200000;

      // 5 requests should pass
      for (let i = 0; i < 5; i++) {
        const res = await checkRateLimit(id, "sensitive", { now: startTime });
        expect(res.allowed).toBe(true);
        expect(res.limit).toBe(RATE_LIMIT_TIERS.sensitive.capacity);
      }

      // 6th request should be blocked
      const blocked = await checkRateLimit(id, "sensitive", { now: startTime });
      expect(blocked.allowed).toBe(false);
      expect(blocked.retryAfter).toBeGreaterThanOrEqual(1);
    });
  });

  describe("Tier Classification (getRateLimitTier)", () => {
    it("classifies sensitive mutation endpoints under 'sensitive' tier", () => {
      expect(getRateLimitTier("/api/internal/github/pulls/review", "POST")).toBe("sensitive");
      expect(getRateLimitTier("/api/internal/github/issues/triage", "POST")).toBe("sensitive");
      expect(getRateLimitTier("/api/orgs/org-123-uuid/billing/checkout", "POST")).toBe("sensitive");
      expect(getRateLimitTier("/api/orgs/billing/checkout", "POST")).toBe("sensitive");
    });

    it("classifies non-POST methods or standard routes under 'general' tier", () => {
      expect(getRateLimitTier("/api/internal/github/pulls/review", "GET")).toBe("general");
      expect(getRateLimitTier("/api/chat", "POST")).toBe("general");
      expect(getRateLimitTier("/dashboard", "GET")).toBe("general");
      expect(getRateLimitTier("/api/orgs", "GET")).toBe("general");
    });
  });

  describe("Whitelisting & Exemption (isRateLimitExempt & isInternalIp)", () => {
    it("whitelists internal and private IP ranges", () => {
      expect(isInternalIp("127.0.0.1")).toBe(true);
      expect(isInternalIp("::1")).toBe(true);
      expect(isInternalIp("localhost")).toBe(true);
      expect(isInternalIp("10.0.0.1")).toBe(true);
      expect(isInternalIp("192.168.1.100")).toBe(true);
      expect(isInternalIp("172.20.1.5")).toBe(true);

      // Public IPs
      expect(isInternalIp("8.8.8.8")).toBe(false);
      expect(isInternalIp("1.1.1.1")).toBe(false);
      expect(isInternalIp("203.0.113.195")).toBe(false);
    });

    it("whitelists system webhooks, health checks, and static assets", () => {
      expect(isRateLimitExempt("/api/github/webhooks")).toBe(true);
      expect(isRateLimitExempt("/api/github/callback")).toBe(true);
      expect(isRateLimitExempt("/api/stripe/webhook")).toBe(true);
      expect(isRateLimitExempt("/api/health")).toBe(true);
      expect(isRateLimitExempt("/api/health/redis")).toBe(true);
      expect(isRateLimitExempt("/status")).toBe(true);
      expect(isRateLimitExempt("/too-many-requests")).toBe(true);
      expect(isRateLimitExempt("/_next/static/chunks/app.js")).toBe(true);
      expect(isRateLimitExempt("/favicon.ico")).toBe(true);

      // Normal application routes are not exempt
      expect(isRateLimitExempt("/dashboard", "203.0.113.1")).toBe(false);
      expect(isRateLimitExempt("/api/chat", "203.0.113.1")).toBe(false);
    });

    it("exempts requests from internal IPs regardless of pathname", () => {
      expect(isRateLimitExempt("/api/internal/github/pulls/review", "127.0.0.1")).toBe(true);
      expect(isRateLimitExempt("/dashboard", "192.168.0.50")).toBe(true);
    });
  });

  describe("Identifier Extraction & Bypass Prevention", () => {
    it("extracts IP from proxy headers safely", () => {
      const reqWithForwarded = new NextRequest("http://localhost:3000/api/test", {
        headers: { "x-forwarded-for": "203.0.113.195, 70.41.3.18" },
      });
      expect(extractClientIp(reqWithForwarded)).toBe("203.0.113.195");

      const reqWithRealIp = new NextRequest("http://localhost:3000/api/test", {
        headers: { "x-real-ip": "198.51.100.4" },
      });
      expect(extractClientIp(reqWithRealIp)).toBe("198.51.100.4");
    });

    it("prioritizes authenticated user ID over IP address", () => {
      const req = new NextRequest("http://localhost:3000/dashboard", {
        headers: {
          "x-user-id": "user-uuid-999",
          "x-forwarded-for": "203.0.113.5",
        },
      });
      expect(getRateLimitIdentifier(req)).toBe("user:user-uuid-999");
    });

    it("extracts session token cookie if user header is absent", () => {
      const req = new NextRequest("http://localhost:3000/dashboard", {
        headers: {
          cookie: "better-auth.session_token=abcdef1234567890abcdef1234567890",
          "x-forwarded-for": "203.0.113.5",
        },
      });
      expect(getRateLimitIdentifier(req)).toBe("session:abcdef1234567890abcdef1234567890");
    });

    it("extracts organization context from route parameter", () => {
      const req = new NextRequest("http://localhost:3000/api/orgs/org-test-uuid/billing/checkout", {
        headers: {
          "x-forwarded-for": "203.0.113.5",
        },
      });
      expect(getRateLimitIdentifier(req)).toBe("org:org-test-uuid");
    });

    it("falls back to client IP if no user/org context exists", () => {
      const req = new NextRequest("http://localhost:3000/pricing", {
        headers: {
          "x-forwarded-for": "203.0.113.77",
        },
      });
      expect(getRateLimitIdentifier(req)).toBe("ip:203.0.113.77");
    });
  });

  describe("Redis Fail-Open Contract", () => {
    it("fails open and allows the request if Redis throws an error", async () => {
      const mockRedis = {
        status: "ready",
        connect: async () => {},
        eval: async () => {
          throw new Error("Redis connection timed out");
        },
      };

      setRedisClientForTesting(mockRedis as never);

      // When Redis throws, checkRateLimit handles gracefully without crashing
      const result = await checkRateLimit("redis-test-user", "general");
      expect(result.allowed).toBe(true);
      expect(result.failedOpen).toBe(true);
      expect(result.remaining).toBe(RATE_LIMIT_TIERS.general.capacity);

      setRedisClientForTesting(null);
    });
  });

  describe("rateLimit Helper Function", () => {
    it("returns exempt: true for whitelisted routes without consuming quota", async () => {
      const req = new NextRequest("http://localhost:3000/api/github/webhooks");
      const res = await rateLimit(req);
      expect(res.exempt).toBe(true);
      expect(res.allowed).toBe(true);
    });

    it("enforces rate limits on protected paths", async () => {
      const req = new NextRequest("http://localhost:3000/api/chat", {
        headers: {
          "x-forwarded-for": "203.0.113.88",
        },
      });

      const res = await rateLimit(req);
      expect(res.exempt).toBe(false);
      expect(res.allowed).toBe(true);
      expect(res.remaining).toBe(59);
    });
  });
});
