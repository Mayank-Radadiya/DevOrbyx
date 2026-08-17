import { describe, expect, it, spyOn } from "bun:test";
import { NextRequest } from "next/server";
import { GET as testAuthGet } from "../src/app/api/test-auth/route";
import { auth } from "../src/lib/auth";
import { requireUser, getServerSession, withAuth, UnauthorizedError } from "../src/lib/auth-utils";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

describe("Server Auth Utilities & Session Extraction", () => {
  it("returns null from getServerSession when no session exists", async () => {
    const session = await getServerSession(new Headers());
    expect(session).toBeNull();
  });

  it("throws UnauthorizedError from requireUser when unauthenticated", async () => {
    expect(async () => {
      await requireUser(new Headers());
    }).toThrow(UnauthorizedError);
  });

  it("fails closed and throws UnauthorizedError when Better Auth session lookup throws", async () => {
    const getSessionSpy = spyOn(authApi, "getSession").mockImplementationOnce(() => {
      throw new Error("Database connection dropped");
    });

    try {
      expect(async () => {
        await requireUser(new Headers());
      }).toThrow(UnauthorizedError);

      const session = await getServerSession(new Headers());
      expect(session).toBeNull();
    } finally {
      getSessionSpy.mockRestore();
    }
  });

  it("extracts valid session and returns authenticated user data via requireUser", async () => {
    const mockUser = {
      id: "a0000000-0000-0000-0000-000000000001",
      email: "developer@devorbit.com",
      name: "octocat",
      avatarUrl: "https://github.com/images/error/octocat_happy.gif",
      githubId: "12345678",
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const mockSession = {
      id: "sess_12345",
      userId: mockUser.id,
      token: "valid_test_token_abc",
      expiresAt: new Date(Date.now() + 3600000),
      createdAt: new Date(),
      updatedAt: new Date(),
      ipAddress: "127.0.0.1",
      userAgent: "TestAgent/1.0",
    };

    const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockUser,
      session: mockSession,
    });

    try {
      const data = await requireUser(
        new Headers({
          cookie: "better-auth.session_token=valid_test_token_abc",
        })
      );

      expect(data).toBeDefined();
      expect(data.user.id).toBe(mockUser.id);
      expect(data.user.name).toBe("octocat");
      expect(data.session.token).toBe("valid_test_token_abc");
    } finally {
      getSessionSpy.mockRestore();
    }
  });

  it("withAuth higher-order function injects authenticated context into route handler", async () => {
    const mockUser = {
      id: "b0000000-0000-0000-0000-000000000002",
      email: "maintainer@devorbit.com",
      name: "maintainer-user",
      avatarUrl: null,
      githubId: "87654321",
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const mockSession = {
      id: "sess_67890",
      userId: mockUser.id,
      token: "valid_maintainer_token",
      expiresAt: new Date(Date.now() + 3600000),
      createdAt: new Date(),
      updatedAt: new Date(),
      ipAddress: "127.0.0.1",
      userAgent: "TestAgent/1.0",
    };

    const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockUser,
      session: mockSession,
    });

    try {
      const protectedHandler = withAuth(async (req, { user }) => {
        return new Response(JSON.stringify({ ok: true, userId: user.id }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      });

      const request = new NextRequest("http://localhost:3000/api/some-endpoint", {
        headers: { cookie: "better-auth.session_token=valid_maintainer_token" },
      });

      const response = await protectedHandler(request);
      expect(response.status).toBe(200);
      const json = await response.json();
      expect(json.ok).toBe(true);
      expect(json.userId).toBe(mockUser.id);
    } finally {
      getSessionSpy.mockRestore();
    }
  });

  it("withAuth catches unauthorized requests and returns 401 response", async () => {
    const protectedHandler = withAuth(async () => {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    const request = new NextRequest("http://localhost:3000/api/some-endpoint");
    const response = await protectedHandler(request);

    expect(response.status).toBe(401);
    const json = await response.json();
    expect(json.error).toBeDefined();
    expect(json.error).toContain("Unauthorized");
  });
});

describe("Protected API Route: GET /api/test-auth", () => {
  it("rejects unauthenticated requests with HTTP 401 Unauthorized", async () => {
    const request = new NextRequest("http://localhost:3000/api/test-auth");
    const response = await testAuthGet(request);

    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body.error).toBeDefined();
    expect(body.status).toBeUndefined();
    expect(body.userId).toBeUndefined();
  });

  it("rejects requests with invalid / tampered cookies (Cookie Swap Test) with 401", async () => {
    // Cookie tampering simulation
    const request = new NextRequest("http://localhost:3000/api/test-auth", {
      headers: {
        cookie: "better-auth.session_token=tampered_invalid_token_xyz999",
      },
    });

    const response = await testAuthGet(request);
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body.error).toBeDefined();
  });

  it("enforces Zero Trust: ignores query params and returns 401 when unauthenticated", async () => {
    const request = new NextRequest(
      "http://localhost:3000/api/test-auth?userId=00000000-0000-0000-0000-000000000000"
    );
    const response = await testAuthGet(request);

    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body.error).toBeDefined();
    expect(body.userId).toBeUndefined();
  });

  it("returns HTTP 200 with authenticated user.id when valid session cookie is provided", async () => {
    const mockUserId = "d1111111-1111-1111-1111-111111111111";
    const mockUser = {
      id: mockUserId,
      email: "alice@devorbit.org",
      name: "alice-dev",
      avatarUrl: "https://github.com/alice.png",
      githubId: "99887766",
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const mockSession = {
      id: "sess_valid_alice",
      userId: mockUserId,
      token: "valid_alice_session_token",
      expiresAt: new Date(Date.now() + 3600000),
      createdAt: new Date(),
      updatedAt: new Date(),
      ipAddress: "127.0.0.1",
      userAgent: "Mozilla/5.0",
    };

    const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockUser,
      session: mockSession,
    });

    try {
      const request = new NextRequest("http://localhost:3000/api/test-auth", {
        headers: {
          cookie: "better-auth.session_token=valid_alice_session_token",
        },
      });

      const response = await testAuthGet(request);
      expect(response.status).toBe(200);

      const body = await response.json();
      expect(body.status).toBe("authenticated");
      expect(body.userId).toBe(mockUserId);
    } finally {
      getSessionSpy.mockRestore();
    }
  });

  it("fails closed with 401 if database or session service encounters an error", async () => {
    const getSessionSpy = spyOn(authApi, "getSession").mockImplementationOnce(() => {
      throw new Error("PostgreSQL timeout or internal exception");
    });

    try {
      const request = new NextRequest("http://localhost:3000/api/test-auth", {
        headers: {
          cookie: "better-auth.session_token=some_token",
        },
      });

      const response = await testAuthGet(request);
      expect(response.status).toBe(401);
      const body = await response.json();
      expect(body.error).toContain("Unauthorized");
    } finally {
      getSessionSpy.mockRestore();
    }
  });
});
