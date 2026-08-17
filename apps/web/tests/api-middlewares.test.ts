import { describe, expect, it, spyOn } from "bun:test";
import { NextRequest, NextResponse } from "next/server";
import { GET as testRbacGet } from "../src/app/api/orgs/[orgId]/test-rbac/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import {
  withRole,
  withOrgRole,
  ForbiddenError,
  createForbiddenResponse,
  extractOrgId,
  type RoleProtectedContext,
} from "../src/lib/api-middlewares";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbSelect = {
  select: (fields: unknown) => {
    from: (table: unknown) => {
      where: (condition: unknown) => {
        limit: (n: number) => Promise<Array<{ role?: string }>>;
      };
    };
  };
};
const dbMock = db as unknown as MockDbSelect;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b2222222-2222-2222-2222-222222222222";

const mockAuthUser = {
  id: testUserId,
  email: "developer@devorbit.com",
  name: "octodev",
  avatarUrl: "https://github.com/octodev.png",
  githubId: "98765432",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_rbac_test_123",
  userId: testUserId,
  token: "valid_rbac_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "RBAC-Tester/1.0",
};

describe("RBAC API Middleware Utilities (api-middlewares.ts)", () => {
  describe("ForbiddenError & createForbiddenResponse", () => {
    it("instantiates ForbiddenError with default and custom messages and status 403", () => {
      const defaultErr = new ForbiddenError();
      expect(defaultErr.status).toBe(403);
      expect(defaultErr.name).toBe("ForbiddenError");
      expect(defaultErr.message).toBe("Forbidden: Insufficient permissions");

      const customErr = new ForbiddenError("Forbidden: Org access revoked");
      expect(customErr.status).toBe(403);
      expect(customErr.message).toBe("Forbidden: Org access revoked");
    });

    it("creates standard 403 JSON responses with fail-closed structure", async () => {
      const response = createForbiddenResponse("Forbidden: Action not allowed");
      expect(response.status).toBe(403);
      const data = await response.json();
      expect(data).toEqual({ error: "Forbidden: Action not allowed" });
    });
  });

  describe("extractOrgId Helper", () => {
    it("extracts valid UUID orgId from route params object", async () => {
      const req = new NextRequest("http://localhost:3000/api/orgs/" + testOrgId + "/test");
      const orgId = await extractOrgId(req, { orgId: testOrgId });
      expect(orgId).toBe(testOrgId);
    });

    it("extracts valid UUID orgId from async Promise route params (Next.js 15/16 App Router)", async () => {
      const req = new NextRequest("http://localhost:3000/api/orgs/" + testOrgId + "/test");
      const orgId = await extractOrgId(req, Promise.resolve({ orgId: testOrgId }));
      expect(orgId).toBe(testOrgId);
    });

    it("extracts valid UUID orgId from catch-all array route params", async () => {
      const req = new NextRequest("http://localhost:3000/api/orgs/" + testOrgId);
      const orgId = await extractOrgId(req, { orgId: [testOrgId] });
      expect(orgId).toBe(testOrgId);
    });

    it("extracts valid UUID orgId from x-org-id header when params lack orgId", async () => {
      const req = new NextRequest("http://localhost:3000/api/projects", {
        headers: { "x-org-id": testOrgId },
      });
      const orgId = await extractOrgId(req);
      expect(orgId).toBe(testOrgId);
    });

    it("extracts valid UUID orgId from query parameters when params lack orgId", async () => {
      const req = new NextRequest(`http://localhost:3000/api/projects?orgId=${testOrgId}`);
      const orgId = await extractOrgId(req);
      expect(orgId).toBe(testOrgId);
    });

    it("extracts valid UUID orgId from JSON POST body when params lack orgId", async () => {
      const req = new NextRequest("http://localhost:3000/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orgId: testOrgId, name: "New Project" }),
      });
      const orgId = await extractOrgId(req);
      expect(orgId).toBe(testOrgId);
    });

    it("returns null when orgId is malformed or invalid UUID", async () => {
      const req = new NextRequest("http://localhost:3000/api/orgs/not-a-valid-uuid/test");
      const orgId = await extractOrgId(req, { orgId: "not-a-valid-uuid" });
      expect(orgId).toBeNull();
    });

    it("returns null when orgId is missing across params, headers, query, and body", async () => {
      const req = new NextRequest("http://localhost:3000/api/general");
      const orgId = await extractOrgId(req);
      expect(orgId).toBeNull();
    });
  });

  describe("withRole Higher-Order Function Unit Tests", () => {
    it("returns 401 Unauthorized if user is unauthenticated", async () => {
      const handlerSpy = spyOn({ fn: async () => NextResponse.json({ ok: true }) }, "fn");
      const wrapped = withRole(
        "maintainer",
        handlerSpy as unknown as (req: NextRequest, ctx: RoleProtectedContext) => Promise<Response>
      );

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/test`);
      const res = await wrapped(req, { params: { orgId: testOrgId } });

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toBeDefined();
      expect(handlerSpy).not.toHaveBeenCalled();
    });

    it("returns 403 Forbidden if orgId cannot be resolved or is invalid UUID", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const handlerSpy = spyOn({ fn: async () => NextResponse.json({ ok: true }) }, "fn");
      const wrapped = withRole(
        "maintainer",
        handlerSpy as unknown as (req: NextRequest, ctx: RoleProtectedContext) => Promise<Response>
      );

      try {
        const req = new NextRequest("http://localhost:3000/api/no-org");
        const res = await wrapped(req, { params: {} });

        expect(res.status).toBe(403);
        const data = await res.json();
        expect(data.error).toContain("Forbidden");
        expect(handlerSpy).not.toHaveBeenCalled();
      } finally {
        getSessionSpy.mockRestore();
      }
    });

    it("returns 403 Forbidden if user is not a member of the organization (getUserOrgRole -> null)", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(() => ({
        from: () => ({
          where: () => ({
            limit: async () => [],
          }),
        }),
      }));

      const handlerSpy = spyOn({ fn: async () => NextResponse.json({ ok: true }) }, "fn");
      const wrapped = withRole(
        "maintainer",
        handlerSpy as unknown as (req: NextRequest, ctx: RoleProtectedContext) => Promise<Response>
      );

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/test`);
        const res = await wrapped(req, { params: { orgId: testOrgId } });

        expect(res.status).toBe(403);
        const data = await res.json();
        expect(data.error).toContain("Forbidden");
        expect(handlerSpy).not.toHaveBeenCalled();
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("returns 403 Forbidden when user has insufficient role (The Escalation Test: contributor vs maintainer)", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(() => ({
        from: () => ({
          where: () => ({
            limit: async () => [{ role: "contributor" }],
          }),
        }),
      }));

      const handlerSpy = spyOn({ fn: async () => NextResponse.json({ ok: true }) }, "fn");
      const wrapped = withRole(
        "maintainer",
        handlerSpy as unknown as (req: NextRequest, ctx: RoleProtectedContext) => Promise<Response>
      );

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/test`);
        const res = await wrapped(req, { params: { orgId: testOrgId } });

        expect(res.status).toBe(403);
        const data = await res.json();
        expect(data.error).toContain("Forbidden");
        expect(handlerSpy).not.toHaveBeenCalled();
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("returns 403 Forbidden when viewer tries contributor or maintainer action", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(() => ({
        from: () => ({
          where: () => ({
            limit: async () => [{ role: "viewer" }],
          }),
        }),
      }));

      const handlerSpy = spyOn({ fn: async () => NextResponse.json({ ok: true }) }, "fn");
      const wrapped = withRole(
        "contributor",
        handlerSpy as unknown as (req: NextRequest, ctx: RoleProtectedContext) => Promise<Response>
      );

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/test`);
        const res = await wrapped(req, { params: { orgId: testOrgId } });

        expect(res.status).toBe(403);
        expect(handlerSpy).not.toHaveBeenCalled();
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("returns 403 Forbidden if database check throws an error (Fail Closed)", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(() => ({
        from: () => ({
          where: () => ({
            limit: async () => {
              throw new Error("PostgreSQL connection timeout");
            },
          }),
        }),
      }));

      const handlerSpy = spyOn({ fn: async () => NextResponse.json({ ok: true }) }, "fn");
      const wrapped = withRole(
        "maintainer",
        handlerSpy as unknown as (req: NextRequest, ctx: RoleProtectedContext) => Promise<Response>
      );

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/test`);
        const res = await wrapped(req, { params: { orgId: testOrgId } });

        expect(res.status).toBe(403);
        expect(handlerSpy).not.toHaveBeenCalled();
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("authorizes maintainer and passes verified user, session, orgId, and userRole to handler", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(() => ({
        from: () => ({
          where: () => ({
            limit: async () => [{ role: "maintainer" }],
          }),
        }),
      }));

      let capturedContext: RoleProtectedContext | undefined;
      const handler = async (req: NextRequest, ctx: RoleProtectedContext) => {
        capturedContext = ctx;
        return NextResponse.json({ success: true });
      };

      const wrapped = withRole("maintainer", handler);

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/test`);
        const res = await wrapped(req, { params: { orgId: testOrgId } });

        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.success).toBe(true);

        expect(capturedContext).toBeDefined();
        expect(capturedContext?.user.id).toBe(testUserId);
        expect(capturedContext?.session.token).toBe(mockAuthSession.token);
        expect(capturedContext?.orgId).toBe(testOrgId);
        expect(capturedContext?.userRole).toBe("maintainer");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("authorizes owner accessing a maintainer-required endpoint (Hierarchical RBAC)", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(() => ({
        from: () => ({
          where: () => ({
            limit: async () => [{ role: "owner" }],
          }),
        }),
      }));

      const wrapped = withOrgRole("maintainer", async (req, { userRole, orgId }) => {
        return NextResponse.json({ authorized: true, userRole, orgId });
      });

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/test`);
        const res = await wrapped(req, { params: Promise.resolve({ orgId: testOrgId }) });

        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.authorized).toBe(true);
        expect(data.userRole).toBe("owner");
        expect(data.orgId).toBe(testOrgId);
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });
  });
});

describe("Protected Test API Route: GET /api/orgs/[orgId]/test-rbac", () => {
  it("rejects unauthenticated requests with HTTP 401 Unauthorized", async () => {
    const request = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/test-rbac`);
    const response = await testRbacGet(request, { params: Promise.resolve({ orgId: testOrgId }) });

    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body.error).toBeDefined();
    expect(body.status).toBeUndefined();
  });

  it("rejects non-member with HTTP 403 Forbidden", async () => {
    const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(() => ({
      from: () => ({
        where: () => ({
          limit: async () => [],
        }),
      }),
    }));

    try {
      const request = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/test-rbac`);
      const response = await testRbacGet(request, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(response.status).toBe(403);
      const body = await response.json();
      expect(body.error).toContain("Forbidden");
    } finally {
      getSessionSpy.mockRestore();
      selectSpy.mockRestore();
    }
  });

  it("rejects contributor with HTTP 403 Forbidden on maintainer test route (The Escalation Test)", async () => {
    const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(() => ({
      from: () => ({
        where: () => ({
          limit: async () => [{ role: "contributor" }],
        }),
      }),
    }));

    try {
      const request = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/test-rbac`);
      const response = await testRbacGet(request, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(response.status).toBe(403);
      const body = await response.json();
      expect(body.error).toContain("Forbidden");
    } finally {
      getSessionSpy.mockRestore();
      selectSpy.mockRestore();
    }
  });

  it("rejects viewer with HTTP 403 Forbidden on maintainer test route", async () => {
    const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(() => ({
      from: () => ({
        where: () => ({
          limit: async () => [{ role: "viewer" }],
        }),
      }),
    }));

    try {
      const request = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/test-rbac`);
      const response = await testRbacGet(request, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(response.status).toBe(403);
      const body = await response.json();
      expect(body.error).toContain("Forbidden");
    } finally {
      getSessionSpy.mockRestore();
      selectSpy.mockRestore();
    }
  });

  it("returns HTTP 200 OK when maintainer accesses the test-rbac endpoint", async () => {
    const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(() => ({
      from: () => ({
        where: () => ({
          limit: async () => [{ role: "maintainer" }],
        }),
      }),
    }));

    try {
      const request = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/test-rbac`);
      const response = await testRbacGet(request, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.status).toBe("authorized");
      expect(body.userId).toBe(testUserId);
      expect(body.orgId).toBe(testOrgId);
      expect(body.role).toBe("maintainer");
    } finally {
      getSessionSpy.mockRestore();
      selectSpy.mockRestore();
    }
  });

  it("returns HTTP 200 OK when owner accesses the test-rbac endpoint (Hierarchy satisfaction)", async () => {
    const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(() => ({
      from: () => ({
        where: () => ({
          limit: async () => [{ role: "owner" }],
        }),
      }),
    }));

    try {
      const request = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/test-rbac`);
      const response = await testRbacGet(request, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.status).toBe("authorized");
      expect(body.userId).toBe(testUserId);
      expect(body.orgId).toBe(testOrgId);
      expect(body.role).toBe("owner");
    } finally {
      getSessionSpy.mockRestore();
      selectSpy.mockRestore();
    }
  });

  it("returns HTTP 403 if orgId is an invalid UUID format", async () => {
    const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    try {
      const request = new NextRequest(`http://localhost:3000/api/orgs/invalid-uuid-123/test-rbac`);
      const response = await testRbacGet(request, {
        params: Promise.resolve({ orgId: "invalid-uuid-123" }),
      });

      expect(response.status).toBe(403);
      const body = await response.json();
      expect(body.error).toContain("Forbidden");
    } finally {
      getSessionSpy.mockRestore();
    }
  });
});
