import { describe, expect, it, beforeEach } from "bun:test";
import { NextRequest } from "next/server";
import { proxy } from "../src/proxy";
import { POST as loginPost } from "../src/app/api/auth/login/route";
import { resetRateLimitStore } from "../src/lib/rate-limit";

describe("Task 186: The Brute Force Auth Test", () => {
  beforeEach(() => {
    resetRateLimitStore();
  });

  async function dispatchLoginRequest(
    clientIp: string,
    body = { email: "attacker@malicious.com", password: "wrongpassword" }
  ) {
    const req = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: {
        "x-forwarded-for": clientIp,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(body),
    });

    // 1. Run through Next.js proxy middleware (intercepts rate limit violations)
    const middlewareRes = await proxy(req);
    if (middlewareRes.status === 429) {
      return middlewareRes;
    }

    // 2. If allowed by middleware, execute the route handler
    return await loginPost(req);
  }

  it("hitting /api/auth/login 6 times rapidly from a mocked IP: 1-5 return 401 Unauthorized, 6th returns 429 Too Many Requests", async () => {
    const mockedIp = "198.51.100.77";
    const responses: Response[] = [];

    for (let i = 1; i <= 6; i++) {
      const res = await dispatchLoginRequest(mockedIp, {
        email: `victim-${i}@company.com`,
        password: `guessed-password-${i}`,
      });
      responses.push(res);
    }

    // Requests 1 through 5 MUST return 401 Unauthorized
    for (let i = 0; i < 5; i++) {
      expect(responses[i].status).toBe(401);
      const json = await responses[i].json();
      expect(json.error).toBe("Unauthorized");
    }

    // The 6th request MUST return 429 Too Many Requests
    const sixthResponse = responses[5];
    expect(sixthResponse.status).toBe(429);
    const sixthJson = await sixthResponse.json();
    expect(sixthJson.error).toBe("Too Many Requests");
    expect(sixthResponse.headers.get("Retry-After")).toBeDefined();
    expect(sixthResponse.headers.get("X-RateLimit-Limit")).toBe("5");
    expect(sixthResponse.headers.get("X-RateLimit-Remaining")).toBe("0");
  });

  it("isolates brute force rate limiting per IP address", async () => {
    const attackerIp = "203.0.113.50";
    const legitimateIp = "203.0.113.99";

    // Attacker exhausts 5 attempts
    for (let i = 1; i <= 5; i++) {
      const res = await dispatchLoginRequest(attackerIp);
      expect(res.status).toBe(401);
    }

    // Attacker 6th attempt is blocked
    const attackerBlocked = await dispatchLoginRequest(attackerIp);
    expect(attackerBlocked.status).toBe(429);

    // Legitimate user on a different IP is allowed (returns 401 for bad creds, not 429)
    const legitimateRes = await dispatchLoginRequest(legitimateIp);
    expect(legitimateRes.status).toBe(401);
  });

  it("defense-in-depth: direct route handler invocation without middleware also enforces 5 req/min limit", async () => {
    const mockedIp = "198.51.100.88";

    for (let i = 1; i <= 5; i++) {
      const req = new NextRequest("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: {
          "x-real-ip": mockedIp,
          "content-type": "application/json",
        },
        body: JSON.stringify({ email: "user@example.com", password: "bad" }),
      });
      const res = await loginPost(req);
      expect(res.status).toBe(401);
    }

    const sixthReq = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: {
        "x-real-ip": mockedIp,
        "content-type": "application/json",
      },
      body: JSON.stringify({ email: "user@example.com", password: "bad" }),
    });
    const sixthRes = await loginPost(sixthReq);
    expect(sixthRes.status).toBe(429);
  });
});
