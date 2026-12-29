import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { NextRequest } from "next/server";
import { auth, getServerSession } from "../src/lib/auth";
import { authClient, signIn, signOut, useSession } from "../src/lib/auth-client";
import { getCurrentLegalVersion } from "../src/lib/legal";
import * as maintenance from "../src/lib/maintenance";
import * as ipAllowlist from "../src/lib/ip-allowlist";
import { proxy, middleware } from "../src/proxy";

const sessionCookie = "better-auth.session_token=valid-test-session-token";
const staleCookie = "better-auth.session_token=expired-test-session-token";
const now = new Date();
const activeSession = {
  user: {
    id: "test-user-id",
    name: "Test User",
    email: "user@example.test",
    image: null,
    emailVerified: true,
    githubId: "123",
    isSuperAdmin: false,
    legalDocumentVersion: getCurrentLegalVersion(),
    tosAcceptedAt: now,
    privacyAcceptedAt: now,
    createdAt: now,
    updatedAt: now,
  },
  session: {
    id: "test-session-id",
    userId: "test-user-id",
    token: "valid-test-session-token",
    expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
    createdAt: now,
    updatedAt: now,
    ipAddress: null,
    userAgent: null,
  },
};

describe("Better Auth Core & Client Integration", () => {
  it("initializes Better Auth server instance with handlers and options", () => {
    expect(auth).toBeDefined();
    expect(auth.handler).toBeDefined();
    expect(auth.api).toBeDefined();
    expect(auth.options).toBeDefined();
    expect(auth.options.user?.fields?.name).toBe("githubUsername");
    expect(auth.options.user?.fields?.image).toBe("avatarUrl");
    expect(auth.options.user?.fields?.emailVerified).toBe("emailVerified");
  });

  it("initializes Better Auth client with React hooks and authentication methods", () => {
    expect(authClient).toBeDefined();
    expect(signIn).toBeDefined();
    expect(signOut).toBeDefined();
    expect(useSession).toBeDefined();
  });

  it("includes issuer in accounts table schema and resolves adapter queries without SQL syntax error", async () => {
    const { accounts } = await import("@devorbyx/db");
    expect(accounts.issuer).toBeDefined();

    // Verify Better Auth internal adapter can execute findAccountByKey without syntax error
    const internalAdapter = (
      auth as unknown as {
        $context?: {
          internalAdapter?: {
            findAccountByKey?: (key: { issuer: string; accountId: string }) => Promise<unknown>;
          };
        };
      }
    ).$context?.internalAdapter;
    if (internalAdapter?.findAccountByKey) {
      const result = await internalAdapter.findAccountByKey({
        issuer: "local:oauth:github",
        accountId: "test-nonexistent-account-id",
      });
      expect(result).toBeNull();
    }
  });
});

describe("Auth Middleware Route Protection", () => {
  beforeEach(() => {
    spyOn(maintenance, "getMaintenanceMode").mockResolvedValue(false);
    spyOn(ipAllowlist, "isNetworkDenied").mockResolvedValue(false);
  });

  afterEach(() => {
    mock.restore();
  });

  it("redirects unauthenticated requests from /dashboard to /sign-in with callbackUrl", async () => {
    const request = new NextRequest("http://localhost:3000/dashboard");
    const response = await proxy(request);

    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toBeDefined();
    expect(location).toContain("/sign-in");
    expect(location).toContain("callbackUrl=%2Fdashboard");
  });

  it("redirects unauthenticated requests from /dashboard/repos/devorbit to /sign-in with callbackUrl", async () => {
    const request = new NextRequest("http://localhost:3000/dashboard/repos/devorbit?view=graph");
    const response = await middleware(request);

    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toContain("/sign-in");
    expect(location).toContain("callbackUrl=%2Fdashboard%2Frepos%2Fdevorbit%3Fview%3Dgraph");
  });

  it("reuses the validated dashboard session during server authentication", async () => {
    const lookup = spyOn(auth.api, "getSession").mockResolvedValueOnce(activeSession);
    const request = new NextRequest("http://localhost:3000/dashboard", {
      headers: { cookie: sessionCookie },
    });
    const response = await middleware(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();

    // Reconstruct the upstream request headers that Next.js applies before rendering.
    const upstreamHeaders = new Headers();
    const overrides = response.headers.get("x-middleware-override-headers")?.split(",") ?? [];
    for (const name of overrides) {
      upstreamHeaders.set(name, response.headers.get(`x-middleware-request-${name}`) ?? "");
    }

    lookup.mockResolvedValue(null);
    expect(await getServerSession(upstreamHeaders)).toEqual(activeSession);
    expect(lookup).toHaveBeenCalledTimes(1);

    upstreamHeaders.set("cookie", staleCookie);
    expect(await getServerSession(upstreamHeaders)).toBeNull();

    upstreamHeaders.set("cookie", sessionCookie);
    const nextRequest = new NextRequest("http://localhost:3000/dashboard", {
      headers: upstreamHeaders,
    });
    expect((await middleware(nextRequest)).status).toBe(307);
  });

  it("redirects authenticated users from /sign-in to /dashboard", async () => {
    spyOn(auth.api, "getSession").mockResolvedValue(activeSession);
    const request = new NextRequest("http://localhost:3000/sign-in", {
      headers: { cookie: sessionCookie },
    });
    const response = await middleware(request);

    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toBe("http://localhost:3000/dashboard");
  });

  it("redirects a stale dashboard session to sign-in once, with its local callback", async () => {
    const lookup = spyOn(auth.api, "getSession").mockResolvedValue(null);
    const request = new NextRequest("http://localhost:3000/dashboard/settings?view=profile", {
      headers: { cookie: staleCookie },
    });
    const response = await proxy(request);

    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toBe(
      "http://localhost:3000/sign-in?callbackUrl=%2Fdashboard%2Fsettings%3Fview%3Dprofile"
    );
    expect(lookup).toHaveBeenCalledTimes(1);

    const signInResponse = await proxy(
      new NextRequest(location!, { headers: { cookie: staleCookie } })
    );
    expect(signInResponse.status).toBe(200);
    expect(signInResponse.headers.get("location")).toBeNull();
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it("allows a visitor with a stale session cookie to open sign-in directly", async () => {
    spyOn(auth.api, "getSession").mockResolvedValue(null);
    const response = await proxy(
      new NextRequest("http://localhost:3000/sign-in", { headers: { cookie: staleCookie } })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("allows unauthenticated users to access /sign-in without redirection", async () => {
    const request = new NextRequest("http://localhost:3000/sign-in");
    const response = await middleware(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("allows public root route / to pass through", async () => {
    const request = new NextRequest("http://localhost:3000/");
    const response = await middleware(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });
});
