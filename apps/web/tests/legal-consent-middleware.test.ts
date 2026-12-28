import { describe, expect, it, mock, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { proxy, middleware } from "../src/proxy";
import { auth } from "../src/lib/auth";
import * as maintenance from "../src/lib/maintenance";
import * as ipAllowlist from "../src/lib/ip-allowlist";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "user-legal-1234-uuid";

describe("Task 183: Legal Agreements & Compliance Acceptance Middleware", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;
  const originalEnvVersion = process.env.NEXT_PUBLIC_CURRENT_LEGAL_VERSION;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_CURRENT_LEGAL_VERSION = "v1.0.0";
    spyOn(maintenance, "getMaintenanceMode").mockResolvedValue(false);
    spyOn(ipAllowlist, "isNetworkDenied").mockResolvedValue(false);
  });

  afterEach(() => {
    mock.restore();
    if (originalEnvVersion !== undefined) {
      process.env.NEXT_PUBLIC_CURRENT_LEGAL_VERSION = originalEnvVersion;
    } else {
      delete process.env.NEXT_PUBLIC_CURRENT_LEGAL_VERSION;
    }
  });

  it("redirects unauthenticated users accessing /dashboard to /sign-in", async () => {
    const req = new NextRequest("http://localhost:3000/dashboard");
    const res = await proxy(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location");
    expect(location).toContain("/sign-in");
    expect(location).toContain("callbackUrl=%2Fdashboard");
  });

  it("redirects unauthenticated users accessing /legal-consent to /sign-in", async () => {
    const req = new NextRequest("http://localhost:3000/legal-consent");
    const res = await proxy(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location");
    expect(location).toContain("/sign-in");
    expect(location).toContain("callbackUrl=%2Flegal-consent");
  });

  it.each(["/dashboard", "/legal-consent", "/admin", "/onboarding"])(
    "denies access to %s when session lookup throws",
    async (pathname) => {
      getSessionSpy = spyOn(authApi, "getSession").mockRejectedValue(new Error("lookup failed"));
      const req = new NextRequest(`http://localhost:3000${pathname}`, {
        headers: { cookie: "better-auth.session_token=unavailable_session_token" },
      });
      const res = await proxy(req);

      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe(
        `http://localhost:3000/sign-in?callbackUrl=${encodeURIComponent(pathname)}`
      );
      expect(getSessionSpy).toHaveBeenCalledTimes(1);
    }
  );

  it("intercepts authenticated user with null legalDocumentVersion and redirects to /legal-consent", async () => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: {
        id: testUserId,
        name: "testuser",
        email: "test@example.com",
        legalDocumentVersion: null,
      },
      session: { id: "sess_1" },
    });

    const req = new NextRequest("http://localhost:3000/dashboard", {
      headers: { cookie: "better-auth.session_token=valid_session_token" },
    });
    const res = await proxy(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location");
    expect(location).toBeDefined();
    expect(location).toContain("/legal-consent");
    expect(location).toContain("callbackUrl=%2Fdashboard");
  });

  it("intercepts authenticated user with outdated legalDocumentVersion (v0.9.0) and redirects to /legal-consent", async () => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: {
        id: testUserId,
        name: "testuser",
        email: "test@example.com",
        legalDocumentVersion: "v0.9.0",
      },
      session: { id: "sess_1" },
    });

    const req = new NextRequest("http://localhost:3000/dashboard/settings?section=privacy", {
      headers: { cookie: "better-auth.session_token=valid_session_token" },
    });
    const res = await middleware(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location");
    expect(location).toBe(
      "http://localhost:3000/legal-consent?callbackUrl=%2Fdashboard%2Fsettings%3Fsection%3Dprivacy"
    );
    expect(getSessionSpy).toHaveBeenCalledTimes(1);
  });

  it("allows access to /dashboard when user has accepted current legal version (v1.0.0)", async () => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: {
        id: testUserId,
        name: "testuser",
        email: "test@example.com",
        legalDocumentVersion: "v1.0.0",
      },
      session: { id: "sess_1" },
    });

    const req = new NextRequest("http://localhost:3000/dashboard", {
      headers: { cookie: "better-auth.session_token=valid_session_token" },
    });
    const res = await proxy(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it("falls back to /dashboard when the consent callback path contains an encoded control character", async () => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: { id: testUserId, legalDocumentVersion: "v0.9.0" },
      session: { id: "sess_1" },
    });
    const req = new NextRequest("http://localhost:3000/dashboard/settings%00", {
      headers: { cookie: "better-auth.session_token=valid_session_token" },
    });
    const res = await proxy(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "http://localhost:3000/legal-consent?callbackUrl=%2Fdashboard"
    );
  });

  it("The API Exemption Test: does NOT block internal API routes for users with outdated legal version", async () => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: {
        id: testUserId,
        name: "testuser",
        email: "test@example.com",
        legalDocumentVersion: "v0.9.0", // Outdated version
      },
      session: { id: "sess_1" },
    });

    // Request to an internal backend API route
    const req = new NextRequest("http://localhost:3000/api/runs/123/cancel", {
      method: "POST",
      headers: {
        cookie: "better-auth.session_token=valid_session_token",
        "content-type": "application/json",
      },
    });
    const res = await proxy(req);

    // Assert the middleware does NOT redirect the API route to /legal-consent
    expect(res.status).not.toBe(307);
    const location = res.headers.get("location");
    expect(location).toBeNull();
    expect(getSessionSpy).not.toHaveBeenCalled();
  });

  it("Version Bumping ('Re-Acceptance' Flow): invalidates existing consents when legal version bumps to v1.1.0", async () => {
    // 1. User accepted v1.0.0
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: {
        id: testUserId,
        name: "testuser",
        email: "test@example.com",
        legalDocumentVersion: "v1.0.0",
      },
      session: { id: "sess_1" },
    });

    // Request while version is v1.0.0 -> Allowed
    process.env.NEXT_PUBLIC_CURRENT_LEGAL_VERSION = "v1.0.0";
    const req1 = new NextRequest("http://localhost:3000/dashboard", {
      headers: { cookie: "better-auth.session_token=valid_session_token" },
    });
    const res1 = await proxy(req1);
    expect(res1.status).toBe(200);

    // 2. Company bumps version to v1.1.0
    process.env.NEXT_PUBLIC_CURRENT_LEGAL_VERSION = "v1.1.0";

    // Request with previous v1.0.0 consent -> Now intercepted and redirected!
    const req2 = new NextRequest("http://localhost:3000/dashboard", {
      headers: { cookie: "better-auth.session_token=valid_session_token" },
    });
    const res2 = await proxy(req2);
    expect(res2.status).toBe(307);
    expect(res2.headers.get("location")).toContain("/legal-consent");

    // 3. User accepts v1.1.0 -> Now allowed again
    getSessionSpy.mockResolvedValue({
      user: {
        id: testUserId,
        name: "testuser",
        email: "test@example.com",
        legalDocumentVersion: "v1.1.0",
      },
      session: { id: "sess_1" },
    });

    const req3 = new NextRequest("http://localhost:3000/dashboard", {
      headers: { cookie: "better-auth.session_token=valid_session_token" },
    });
    const res3 = await proxy(req3);
    expect(res3.status).toBe(200);
  });
});
