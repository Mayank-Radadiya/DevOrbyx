import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { POST as acceptInvitePost } from "../src/app/api/invites/[token]/accept/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbChain = {
  from: (table?: unknown) => MockDbChain;
  where: (condition?: unknown) => Promise<unknown[]> & MockDbChain;
  limit: (n: number) => Promise<unknown[]>;
  values: (vals?: unknown) => MockDbChain;
  onConflictDoNothing: (config?: unknown) => Promise<unknown[]>;
};

type MockTx = {
  select: (fields?: unknown) => MockDbChain;
  insert: (table?: unknown) => MockDbChain;
  delete: (table?: unknown) => MockDbChain;
};

type MockDbClient = {
  select: (fields?: unknown) => MockDbChain;
  insert: (table?: unknown) => MockDbChain;
  delete: (table?: unknown) => MockDbChain;
  transaction: <T>(cb: (tx: MockTx) => Promise<T>) => Promise<T>;
};
const dbMock = db as unknown as MockDbClient;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testToken = "valid_secure_hex_token_1234567890abcdef1234567890abcdef1234567890";

const mockAuthUser = {
  id: testUserId,
  email: "victim@example.com",
  name: "victim_user",
  avatarUrl: "https://github.com/victim.png",
  githubId: "123456",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_accept_test_123",
  userId: testUserId,
  token: "valid_session_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Accept-Tester/1.0",
};

describe("Task 70: Invitation Acceptance API (POST /api/invites/[token]/accept)", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  beforeEach(() => {
    const insertSpy = spyOn(dbMock, "insert").mockImplementation(
      () =>
        ({
          values: () => ({
            returning: async () => [{ id: "audit_mock_id" }],
          }),
        }) as unknown as MockDbChain
    );
    activeSpies.push(insertSpy);
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });
  it("returns 401 Unauthorized if caller is unauthenticated", async () => {
    const req = new NextRequest(`http://localhost:3000/api/invites/${testToken}/accept`, {
      method: "POST",
    });

    const res = await acceptInvitePost(req, {
      params: Promise.resolve({ token: testToken }),
    });

    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error).toContain("Unauthorized");
  });

  it("returns 400 Bad Request if token parameter is empty", async () => {
    const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    try {
      const req = new NextRequest(`http://localhost:3000/api/invites//accept`, {
        method: "POST",
      });

      const res = await acceptInvitePost(req, {
        params: Promise.resolve({ token: "" }),
      });

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("Invalid invitation token");
    } finally {
      getSessionSpy.mockRestore();
    }
  });

  it("returns 404 Not Found if token does not exist in org_invites", async () => {
    const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    const txSpy = spyOn(dbMock, "transaction").mockImplementationOnce(async (cb) => {
      const mockTx: MockTx = {
        select: () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => [],
              }),
            }),
          }) as unknown as MockDbChain,
        insert: () => ({}) as unknown as MockDbChain,
        delete: () => ({}) as unknown as MockDbChain,
      };
      return cb(mockTx);
    });

    try {
      const req = new NextRequest(`http://localhost:3000/api/invites/${testToken}/accept`, {
        method: "POST",
      });

      const res = await acceptInvitePost(req, {
        params: Promise.resolve({ token: testToken }),
      });

      expect(res.status).toBe(404);
      const data = await res.json();
      expect(data.error).toContain("Invitation not found");
    } finally {
      getSessionSpy.mockRestore();
      txSpy.mockRestore();
    }
  });

  it("returns 410 Gone if invitation token is expired", async () => {
    const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    const expiredInvite = {
      id: "inv_expired",
      orgId: testOrgId,
      email: "victim@example.com",
      role: "contributor",
      token: testToken,
      expiresAt: new Date(Date.now() - 3600000), // 1 hour ago
      createdAt: new Date(),
    };

    const txSpy = spyOn(dbMock, "transaction").mockImplementationOnce(async (cb) => {
      const mockTx: MockTx = {
        select: () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => [expiredInvite],
              }),
            }),
          }) as unknown as MockDbChain,
        insert: () => ({}) as unknown as MockDbChain,
        delete: () => ({}) as unknown as MockDbChain,
      };
      return cb(mockTx);
    });

    try {
      const req = new NextRequest(`http://localhost:3000/api/invites/${testToken}/accept`, {
        method: "POST",
      });

      const res = await acceptInvitePost(req, {
        params: Promise.resolve({ token: testToken }),
      });

      expect(res.status).toBe(410);
      const data = await res.json();
      expect(data.error).toContain("Invitation has expired");
    } finally {
      getSessionSpy.mockRestore();
      txSpy.mockRestore();
    }
  });

  it("The Email Mismatch Security Test: returns 403 Forbidden and aborts without deleting invite when emails mismatch", async () => {
    const attackerUser = {
      ...mockAuthUser,
      id: "attacker_user_id_999",
      email: "attacker@example.com",
    };

    const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: attackerUser,
      session: mockAuthSession,
    });

    const validInvite = {
      id: "inv_valid",
      orgId: testOrgId,
      email: "victim@example.com",
      role: "contributor",
      token: testToken,
      expiresAt: new Date(Date.now() + 7 * 24 * 3600000),
      createdAt: new Date(),
    };

    let deleteCalled = false;
    let insertCalled = false;

    const txSpy = spyOn(dbMock, "transaction").mockImplementationOnce(async (cb) => {
      const mockTx: MockTx = {
        select: () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => [validInvite],
              }),
            }),
          }) as unknown as MockDbChain,
        insert: () => {
          insertCalled = true;
          return {} as unknown as MockDbChain;
        },
        delete: () => {
          deleteCalled = true;
          return {} as unknown as MockDbChain;
        },
      };
      return cb(mockTx);
    });

    try {
      const req = new NextRequest(`http://localhost:3000/api/invites/${testToken}/accept`, {
        method: "POST",
      });

      const res = await acceptInvitePost(req, {
        params: Promise.resolve({ token: testToken }),
      });

      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error).toContain("Authenticated email does not match invitation recipient");

      // Verify that neither membership insert nor invite deletion was executed!
      expect(insertCalled).toBe(false);
      expect(deleteCalled).toBe(false);
    } finally {
      getSessionSpy.mockRestore();
      txSpy.mockRestore();
    }
  });

  it("successfully consumes invite, creates org membership in transaction, and returns 200 OK with org slug", async () => {
    const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    const validInvite = {
      id: "inv_valid_123",
      orgId: testOrgId,
      email: "  Victim@Example.COM  ", // Case & whitespace variance
      role: "maintainer",
      token: testToken,
      expiresAt: new Date(Date.now() + 7 * 24 * 3600000),
      createdAt: new Date(),
    };

    const mockOrg = {
      id: testOrgId,
      name: "Acme Cloud",
      slug: "acme-cloud",
    };

    let selectCallCount = 0;
    let insertedMembership: Record<string, unknown> | null = null;
    let deletedToken: string | null = null;

    const txSpy = spyOn(dbMock, "transaction").mockImplementationOnce(async (cb) => {
      const mockTx: MockTx = {
        select: () =>
          ({
            from: () => ({
              where: () => ({
                for: async () => [mockOrg],
                limit: async () => {
                  selectCallCount++;
                  if (selectCallCount === 1) {
                    return [validInvite];
                  }
                  return [mockOrg];
                },
              }),
            }),
          }) as unknown as MockDbChain,
        insert: () =>
          ({
            values: (vals: Record<string, unknown>) => {
              insertedMembership = vals;
              return {
                onConflictDoNothing: async () => [],
              };
            },
          }) as unknown as MockDbChain,
        delete: () =>
          ({
            where: () => ({
              returning: async () => {
                deletedToken = testToken;
                return [{ role: validInvite.role }];
              },
            }),
          }) as unknown as MockDbChain,
      };
      return cb(mockTx);
    });

    try {
      const req = new NextRequest(`http://localhost:3000/api/invites/${testToken}/accept`, {
        method: "POST",
      });

      const res = await acceptInvitePost(req, {
        params: Promise.resolve({ token: testToken }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.slug).toBe("acme-cloud");
      expect(data.orgId).toBe(testOrgId);

      // Verify membership creation
      const membership = insertedMembership as Record<string, unknown> | null;
      expect(membership).not.toBeNull();
      expect(membership?.orgId).toBe(testOrgId);
      expect(membership?.userId).toBe(testUserId);
      expect(membership?.role).toBe("maintainer");

      // Verify invite was deleted/consumed
      expect(deletedToken as string | null).toBe(testToken);
    } finally {
      getSessionSpy.mockRestore();
      txSpy.mockRestore();
    }
  });

  it("handles 'Already a Member' edge case gracefully by deleting redundant invite and returning 200 OK", async () => {
    const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    const validInvite = {
      id: "inv_redundant",
      orgId: testOrgId,
      email: "victim@example.com",
      role: "contributor",
      token: testToken,
      expiresAt: new Date(Date.now() + 7 * 24 * 3600000),
      createdAt: new Date(),
    };

    const mockOrg = {
      id: testOrgId,
      name: "Acme Cloud",
      slug: "acme-cloud",
    };

    let selectCallCount = 0;
    let deletedToken: string | null = null;

    const txSpy = spyOn(dbMock, "transaction").mockImplementationOnce(async (cb) => {
      const mockTx: MockTx = {
        select: () =>
          ({
            from: () => ({
              where: () => ({
                for: async () => [mockOrg],
                limit: async () => {
                  selectCallCount++;
                  if (selectCallCount === 1) {
                    return [validInvite];
                  }
                  return [mockOrg];
                },
              }),
            }),
          }) as unknown as MockDbChain,
        insert: () =>
          ({
            values: () => ({
              onConflictDoNothing: async () => [], // Simulates existing membership collision
            }),
          }) as unknown as MockDbChain,
        delete: () =>
          ({
            where: () => ({
              returning: async () => {
                deletedToken = testToken;
                return [{ role: validInvite.role }];
              },
            }),
          }) as unknown as MockDbChain,
      };
      return cb(mockTx);
    });

    try {
      const req = new NextRequest(`http://localhost:3000/api/invites/${testToken}/accept`, {
        method: "POST",
      });

      const res = await acceptInvitePost(req, {
        params: Promise.resolve({ token: testToken }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.slug).toBe("acme-cloud");

      // Verify redundant invite is still consumed/deleted
      expect(deletedToken as string | null).toBe(testToken);
    } finally {
      getSessionSpy.mockRestore();
      txSpy.mockRestore();
    }
  });

  it("The Token Re-use Test: second POST with the same token returns 404 after first consumes it", async () => {
    const validInvite = {
      id: "inv_reuse_123",
      orgId: testOrgId,
      email: "victim@example.com",
      role: "viewer",
      token: testToken,
      expiresAt: new Date(Date.now() + 7 * 24 * 3600000),
      createdAt: new Date(),
    };

    const mockOrg = {
      id: testOrgId,
      name: "Acme Cloud",
      slug: "acme-cloud",
    };

    const buildTxSpy = (inviteRows: unknown[]) => {
      let selectCallCount = 0;
      return spyOn(dbMock, "transaction").mockImplementationOnce(async (cb) => {
        const mockTx: MockTx = {
          select: () =>
            ({
              from: () => ({
                where: () => ({
                  for: async () => [mockOrg],
                  limit: async () => {
                    selectCallCount++;
                    if (selectCallCount === 1) return inviteRows;
                    return [mockOrg];
                  },
                }),
              }),
            }) as unknown as MockDbChain,
          insert: () =>
            ({
              values: () => ({
                onConflictDoNothing: async () => [],
              }),
            }) as unknown as MockDbChain,
          delete: () =>
            ({
              where: () => ({
                returning: async () => [{ role: validInvite.role }],
              }),
            }) as unknown as MockDbChain,
        };
        return cb(mockTx);
      });
    };

    // First accept: valid token → 200 OK, membership created, invite deleted.
    const firstSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    const firstTxSpy = buildTxSpy([validInvite]);
    try {
      const req = new NextRequest(`http://localhost:3000/api/invites/${testToken}/accept`, {
        method: "POST",
      });
      const res = await acceptInvitePost(req, {
        params: Promise.resolve({ token: testToken }),
      });
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
    } finally {
      firstSessionSpy.mockRestore();
      firstTxSpy.mockRestore();
    }

    // Second accept with the exact same token → 404 (invite row gone).
    const secondSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    const secondTxSpy = buildTxSpy([]);
    try {
      const req = new NextRequest(`http://localhost:3000/api/invites/${testToken}/accept`, {
        method: "POST",
      });
      const res = await acceptInvitePost(req, {
        params: Promise.resolve({ token: testToken }),
      });
      expect(res.status).toBe(404);
      const data = await res.json();
      expect(data.error).toContain("already accepted");
    } finally {
      secondSessionSpy.mockRestore();
      secondTxSpy.mockRestore();
    }
  });
});
