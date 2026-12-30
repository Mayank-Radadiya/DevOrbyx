import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { NextRequest, NextResponse } from "next/server";
import {
  checkRateLimit,
  checkMultiRateLimit,
  createRateLimitHeaders,
  createRateLimitResponse,
  getRateLimitTier,
  resetRateLimitStore,
  setRedisClientForTesting,
  RATE_LIMIT_TIERS,
  ACTOR_RATE_LIMITS,
} from "../src/lib/rate-limit";
import { proxy } from "../src/proxy";
import { POST as webhookPost } from "../src/app/api/github/webhooks/route";
import * as githubModule from "../src/lib/github";
import * as ipAllowlist from "../src/lib/ip-allowlist";

describe("Task 150: Rate Limiting for API Routes", () => {
  beforeEach(() => {
    resetRateLimitStore();
  });

  describe("1. Suggested Test: The 429 Threshold Test", () => {
    it("configures a mock limit of 5 req/min for a userId: requests 1-5 return 200 OK, request 6 returns 429 with proper Reset header", async () => {
      const mockLimitConfig = { capacity: 5, refillRate: 5 / 60, windowSeconds: 60 };
      const userId = "user-threshold-test-150";

      // Mock endpoint guarded by rate limiter utility
      async function mockGuardedApi(req: NextRequest): Promise<Response> {
        const uId = req.headers.get("x-user-id") || "anonymous";
        const result = await checkRateLimit(`user:${uId}`, mockLimitConfig);

        if (!result.allowed) {
          return createRateLimitResponse(result, "Rate limit exceeded");
        }

        const headers = createRateLimitHeaders(result);
        return NextResponse.json(
          { success: true, remaining: result.remaining },
          { status: 200, headers }
        );
      }

      // Requests 1 to 5 return 200 OK
      for (let i = 1; i <= 5; i++) {
        const req = new NextRequest("http://localhost:3000/api/plan", {
          headers: { "x-user-id": userId },
        });
        const res = await mockGuardedApi(req);
        expect(res.status).toBe(200);
        expect(res.headers.get("X-RateLimit-Limit")).toBe("5");
        expect(res.headers.get("X-RateLimit-Remaining")).toBe(String(5 - i));
      }

      // Request 6 immediately returns 429 Too Many Requests
      const req6 = new NextRequest("http://localhost:3000/api/plan", {
        headers: { "x-user-id": userId },
      });
      const res6 = await mockGuardedApi(req6);

      expect(res6.status).toBe(429);
      expect(res6.headers.get("X-RateLimit-Limit")).toBe("5");
      expect(res6.headers.get("X-RateLimit-Remaining")).toBe("0");
      expect(res6.headers.get("X-RateLimit-Reset")).toBeDefined();
      expect(Number(res6.headers.get("X-RateLimit-Reset"))).toBeGreaterThan(0);
      expect(res6.headers.get("Retry-After")).toBeDefined();
      expect(Number(res6.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);

      const json = await res6.json();
      expect(json.error).toBe("Too Many Requests");
      expect(json.retryAfter).toBeGreaterThanOrEqual(1);
    });
  });

  describe("2. Multi-Tier Simultaneous Enforcement", () => {
    it("enforces per-user limit independently while sharing per-org limit", async () => {
      const orgId = "org-shared-quota";
      const userA = "user-alice";
      const userB = "user-bob";

      // 3 per user, 5 per org
      const userTier = { capacity: 3, refillRate: 3 / 60, windowSeconds: 60 };
      const orgTier = { capacity: 5, refillRate: 5 / 60, windowSeconds: 60 };

      // Alice uses all 3 of her user tokens
      for (let i = 0; i < 3; i++) {
        const res = await checkMultiRateLimit([
          { key: `user:${userA}`, tier: userTier, type: "user" },
          { key: `org:${orgId}`, tier: orgTier, type: "org" },
        ]);
        expect(res.allowed).toBe(true);
      }

      // Alice's 4th request exceeds user limit
      const aliceExceeded = await checkMultiRateLimit([
        { key: `user:${userA}`, tier: userTier, type: "user" },
        { key: `org:${orgId}`, tier: orgTier, type: "org" },
      ]);
      expect(aliceExceeded.allowed).toBe(false);
      expect(aliceExceeded.limit).toBe(3);
      expect(aliceExceeded.breachedType).toBe("user");

      // Bob in same org still has his user tokens, but org only has 2 left (5 - 3 = 2)
      const bobRes1 = await checkMultiRateLimit([
        { key: `user:${userB}`, tier: userTier, type: "user" },
        { key: `org:${orgId}`, tier: orgTier, type: "org" },
      ]);
      expect(bobRes1.allowed).toBe(true);

      const bobRes2 = await checkMultiRateLimit([
        { key: `user:${userB}`, tier: userTier, type: "user" },
        { key: `org:${orgId}`, tier: orgTier, type: "org" },
      ]);
      expect(bobRes2.allowed).toBe(true);

      // Org limit of 5 is now reached (Alice 3 + Bob 2 = 5). Bob's 3rd request is blocked by org limit!
      const bobOrgBlocked = await checkMultiRateLimit([
        { key: `user:${userB}`, tier: userTier, type: "user" },
        { key: `org:${orgId}`, tier: orgTier, type: "org" },
      ]);
      expect(bobOrgBlocked.allowed).toBe(false);
      expect(bobOrgBlocked.limit).toBe(5);
      expect(bobOrgBlocked.breachedType).toBe("org");
    });

    it("does not deduct tokens from any bucket when a multi-tier request is rejected", async () => {
      const userKey = "user-no-leak";
      const orgKey = "org-no-leak";

      // User has 1 token, org has 10
      const userTier = { capacity: 1, refillRate: 1 / 60, windowSeconds: 60 };
      const orgTier = { capacity: 10, refillRate: 10 / 60, windowSeconds: 60 };

      // 1st request allowed
      const res1 = await checkMultiRateLimit([
        { key: `user:${userKey}`, tier: userTier, type: "user" },
        { key: `org:${orgKey}`, tier: orgTier, type: "org" },
      ]);
      expect(res1.allowed).toBe(true);

      // 2nd request blocked because user exhausted
      const res2 = await checkMultiRateLimit([
        { key: `user:${userKey}`, tier: userTier, type: "user" },
        { key: `org:${orgKey}`, tier: orgTier, type: "org" },
      ]);
      expect(res2.allowed).toBe(false);

      // Another user in the same org should still find org with 9 tokens remaining (not decremented by blocked req)
      const resOther = await checkMultiRateLimit([
        {
          key: "user:other",
          tier: { capacity: 10, refillRate: 1, windowSeconds: 60 },
          type: "user",
        },
        { key: `org:${orgKey}`, tier: orgTier, type: "org" },
      ]);
      expect(resOther.allowed).toBe(true);
      expect(resOther.remaining).toBe(8); // 10 - 1 (from res1) - 1 (from resOther) = 8
    });
  });

  describe("3. Edge Case: Webhook Receiver (Origin IP & Installation ID)", () => {
    it("rate limits a noisy repository/installation to prevent starving global webhook intake", async () => {
      const secret = "test-secret-task150";
      const verifySpy = spyOn(githubModule, "verifyGitHubWebhookSignature").mockReturnValue(true);
      const secretSpy = spyOn(githubModule, "getGitHubWebhookSecret").mockReturnValue(secret);

      const noisyInstallationId = "inst-999001";
      const cleanInstallationId = "inst-999002";

      const noisyPayload = JSON.stringify({
        action: "opened",
        installation: { id: noisyInstallationId },
      });

      const cleanPayload = JSON.stringify({
        action: "opened",
        installation: { id: cleanInstallationId },
      });

      // Noisy installation fires requests up to capacity (exhausts capacity)
      const limit = ACTOR_RATE_LIMITS.user.webhook?.capacity ?? 60;
      for (let i = 0; i < limit; i++) {
        const req = new NextRequest("http://localhost:3000/api/github/webhooks", {
          method: "POST",
          headers: {
            "x-hub-signature-256": "sha256=test",
            "x-github-event": "issues",
            "x-github-delivery": `noisy-delivery-${i}`,
            "x-forwarded-for": "198.51.100.150",
          },
          body: noisyPayload,
        });
        const res = await webhookPost(req);
        expect(res.status).toBe(200);
      }

      // Next request from noisy installation is blocked with 429
      const noisyReqBlocked = new NextRequest("http://localhost:3000/api/github/webhooks", {
        method: "POST",
        headers: {
          "x-hub-signature-256": "sha256=test",
          "x-github-event": "issues",
          "x-github-delivery": `noisy-delivery-${limit + 1}`,
          "x-forwarded-for": "198.51.100.150",
        },
        body: noisyPayload,
      });
      const resBlocked = await webhookPost(noisyReqBlocked);
      expect(resBlocked.status).toBe(429);
      expect(resBlocked.headers.get("X-RateLimit-Limit")).toBe(String(limit));
      expect(resBlocked.headers.get("X-RateLimit-Remaining")).toBe("0");
      expect(resBlocked.headers.get("Retry-After")).toBeDefined();

      const json = await resBlocked.json();
      expect(json.error).toBe("Too Many Requests");
      expect(json.message).toContain(noisyInstallationId);

      // Meanwhile, clean installation is NOT blocked
      const cleanReq = new NextRequest("http://localhost:3000/api/github/webhooks", {
        method: "POST",
        headers: {
          "x-hub-signature-256": "sha256=test",
          "x-github-event": "issues",
          "x-github-delivery": "clean-delivery-1",
          "x-forwarded-for": "198.51.100.151",
        },
        body: cleanPayload,
      });
      const resClean = await webhookPost(cleanReq);
      expect(resClean.status).toBe(200);

      verifySpy.mockRestore();
      secretSpy.mockRestore();
    });
  });

  describe("4. High-Impact Endpoints: Plan Generation & Run Execution", () => {
    beforeEach(() => {
      // Use an allowed organization so the real proxy can exercise rate limits without Postgres.
      spyOn(ipAllowlist, "isNetworkDenied").mockResolvedValue(false);
    });

    afterEach(() => {
      mock.restore();
    });

    it("classifies plan generation and run creation routes correctly", () => {
      expect(getRateLimitTier("/api/orgs/org-1/repos/repo-1/issues/issue-1/plan", "POST")).toBe(
        "plan_generation"
      );
      expect(getRateLimitTier("/api/repos/repo-1/issues/issue-1/plan", "POST")).toBe(
        "plan_generation"
      );
      expect(getRateLimitTier("/api/orgs/org-1/repos/repo-1/runs", "POST")).toBe("run_creation");
      expect(getRateLimitTier("/api/orgs/org-1/repos/repo-1/runs/run-1/rerun", "POST")).toBe(
        "run_creation"
      );
      expect(getRateLimitTier("/api/github/webhooks", "POST")).toBe("webhook");
    });

    it("enforces plan generation limit (10 req/min per user) in middleware proxy", async () => {
      const clientIp = "198.51.100.180";
      const userId = "plan-user-150";

      // 10 requests pass
      for (let i = 0; i < 10; i++) {
        const req = new NextRequest(
          "http://localhost:3000/api/orgs/11111111-1111-1111-1111-111111111111/repos/22222222-2222-2222-2222-222222222222/issues/33333333-3333-3333-3333-333333333333/plan",
          {
            method: "POST",
            headers: {
              "x-user-id": userId,
              "x-forwarded-for": clientIp,
              accept: "application/json",
            },
          }
        );
        const res = await proxy(req);
        expect(res.status).toBe(200);
      }

      // 11th request blocked
      const req11 = new NextRequest(
        "http://localhost:3000/api/orgs/11111111-1111-1111-1111-111111111111/repos/22222222-2222-2222-2222-222222222222/issues/33333333-3333-3333-3333-333333333333/plan",
        {
          method: "POST",
          headers: {
            "x-user-id": userId,
            "x-forwarded-for": clientIp,
            accept: "application/json",
          },
        }
      );
      const res11 = await proxy(req11);
      expect(res11.status).toBe(429);
      expect(res11.headers.get("X-RateLimit-Limit")).toBe("10");
      expect(res11.headers.get("X-RateLimit-Remaining")).toBe("0");
      expect(res11.headers.get("Retry-After")).toBeDefined();
    });

    it("enforces run creation limit (10 req/min per user) in middleware proxy", async () => {
      const clientIp = "198.51.100.181";
      const userId = "run-user-150";

      // 10 requests pass
      for (let i = 0; i < 10; i++) {
        const req = new NextRequest(
          "http://localhost:3000/api/orgs/11111111-1111-1111-1111-111111111111/repos/22222222-2222-2222-2222-222222222222/runs",
          {
            method: "POST",
            headers: {
              "x-user-id": userId,
              "x-forwarded-for": clientIp,
              accept: "application/json",
            },
          }
        );
        const res = await proxy(req);
        expect(res.status).toBe(200);
      }

      // 11th request blocked
      const req11 = new NextRequest(
        "http://localhost:3000/api/orgs/11111111-1111-1111-1111-111111111111/repos/22222222-2222-2222-2222-222222222222/runs",
        {
          method: "POST",
          headers: {
            "x-user-id": userId,
            "x-forwarded-for": clientIp,
            accept: "application/json",
          },
        }
      );
      const res11 = await proxy(req11);
      expect(res11.status).toBe(429);
      expect(res11.headers.get("X-RateLimit-Limit")).toBe("10");
      expect(res11.headers.get("X-RateLimit-Remaining")).toBe("0");
    });
  });

  describe("5. Distributed Redis & Fail-Open Resilience", () => {
    it("executes multi-tier check against a mock Redis client returning atomic results", async () => {
      let evalCalled = false;
      const mockRedis = {
        status: "ready",
        connect: async () => {},
        eval: async () => {
          evalCalled = true;
          // Returns: [allowed: 1, remaining: 9, retryAfter: 0, reset: 1750000000, breachedIdx: 0]
          return [1, 9, 0, 1750000000, 0];
        },
      };

      setRedisClientForTesting(mockRedis as never);

      const result = await checkMultiRateLimit([
        { key: "redis-user-1", tier: "plan_generation", type: "user" },
        { key: "redis-org-1", tier: "plan_generation", type: "org" },
      ]);

      expect(evalCalled).toBe(true);
      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(9);
      expect(result.reset).toBe(1750000000);

      setRedisClientForTesting(null);
    });

    it("fails open gracefully when Redis command fails or times out", async () => {
      const mockFailingRedis = {
        status: "ready",
        connect: async () => {},
        eval: async () => {
          throw new Error("ECONNREFUSED: Redis cluster unreachable");
        },
      };

      setRedisClientForTesting(mockFailingRedis as never);

      const result = await checkMultiRateLimit([
        { key: "failing-user-1", tier: "general", type: "user" },
        { key: "failing-org-1", tier: "general", type: "org" },
      ]);

      expect(result.allowed).toBe(true);
      expect(result.failedOpen).toBe(true);
      expect(result.remaining).toBe(RATE_LIMIT_TIERS.general.capacity);

      setRedisClientForTesting(null);
    });
  });
});
