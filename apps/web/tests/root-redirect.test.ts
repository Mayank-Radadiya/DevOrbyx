import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { NextRequest } from "next/server";
import { proxy } from "../src/proxy";
import { auth } from "../src/lib/auth";
import * as maintenance from "../src/lib/maintenance";

describe("Task 176: Root Redirect", () => {
  beforeEach(() => {
    spyOn(maintenance, "getMaintenanceMode").mockResolvedValue(false);
  });

  afterEach(() => {
    mock.restore();
  });

  it("returns 200 for unauthenticated request to /", async () => {
    const req = new NextRequest("http://localhost:3000/");
    const res = await proxy(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it("redirects authenticated request on / to /dashboard (307/308)", async () => {
    const now = new Date();
    spyOn(auth.api, "getSession").mockResolvedValue({
      user: {
        id: "root-test-user",
        name: "Test User",
        email: "user@example.test",
        emailVerified: true,
        githubId: "123",
        isSuperAdmin: false,
        createdAt: now,
        updatedAt: now,
      },
      session: {
        id: "root-test-session",
        userId: "root-test-user",
        token: "valid-test-session-token",
        expiresAt: new Date(now.getTime() + 60_000),
        createdAt: now,
        updatedAt: now,
      },
    });
    const req = new NextRequest("http://localhost:3000/", {
      headers: { cookie: "better-auth.session_token=valid-test-session-token" },
    });
    const res = await proxy(req);
    expect([307, 308]).toContain(res.status);
    expect(res.headers.get("location")).toContain("/dashboard");
  });

  it("serves the public root for a cookie without a valid session", async () => {
    const req = new NextRequest("http://localhost:3000/", {
      headers: { cookie: "better-auth.session_token=invalid-unsigned-token" },
    });
    const res = await proxy(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });
});
