import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { POST as askPost } from "../src/app/api/repos/[repoId]/ask/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testRepoId = "c1111111-1111-1111-1111-111111111111";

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
  id: "sess_ask_alias_123",
  userId: testUserId,
  token: "valid_ask_alias_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Ask-Alias-Tester/1.0",
};

const mockActiveRepo = {
  id: testRepoId,
  orgId: testOrgId,
  fullName: "acme/devorbit-engine",
  isActive: true,
};

function createSelectMock(userRole: string | null, repoRecord: any = mockActiveRepo) {
  return spyOn(db, "select").mockImplementation(((fields?: any) => {
    // Repo lookup query in ask route
    if (fields && fields.orgId && !fields.role) {
      return {
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve(repoRecord ? [repoRecord] : []),
          }),
        }),
      };
    }
    // RBAC query from getUserOrgRole
    if (fields && fields.role) {
      return {
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve(userRole ? [{ orgId: testOrgId, role: userRole }] : []),
          }),
        }),
      };
    }
    // General repo query fallback
    return {
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve(repoRecord ? [repoRecord] : []),
        }),
      }),
    };
  }) as any);
}

describe("Spec Path Alias Route: POST /api/repos/[repoId]/ask", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
  });

  it("returns 401 Unauthorized if caller is unauthenticated", async () => {
    getSessionSpy.mockResolvedValueOnce(null);

    const req = new NextRequest(`http://localhost:3000/api/repos/${testRepoId}/ask`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", content: "Hello" }],
      }),
    });

    const res = await askPost(req, {
      params: Promise.resolve({ repoId: testRepoId }),
    });

    expect(res.status).toBe(401);
  });

  it("returns 400 Bad Request if repoId is invalid UUID format", async () => {
    const req = new NextRequest("http://localhost:3000/api/repos/invalid-uuid/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", content: "Hello" }],
      }),
    });

    const res = await askPost(req, {
      params: Promise.resolve({ repoId: "invalid-uuid" }),
    });

    expect(res.status).toBe(400);
  });

  it("returns 404 Not Found if repository does not exist", async () => {
    const selectSpy = createSelectMock("contributor", null);

    try {
      const req = new NextRequest(`http://localhost:3000/api/repos/${testRepoId}/ask`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          messages: [{ role: "user", content: "Hello" }],
        }),
      });

      const res = await askPost(req, {
        params: Promise.resolve({ repoId: testRepoId }),
      });

      expect(res.status).toBe(404);
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("returns 403 Forbidden if user lacks contributor role", async () => {
    const selectSpy = createSelectMock("viewer");

    try {
      const req = new NextRequest(`http://localhost:3000/api/repos/${testRepoId}/ask`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          messages: [{ role: "user", content: "Hello" }],
        }),
      });

      const res = await askPost(req, {
        params: Promise.resolve({ repoId: testRepoId }),
      });

      expect(res.status).toBe(403);
    } finally {
      selectSpy.mockRestore();
    }
  });
});
