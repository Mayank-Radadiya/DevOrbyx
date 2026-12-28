import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { NextRequest } from "next/server";
import {
  POST as createInvitePost,
  GET as listInvitesGet,
} from "../src/app/api/orgs/[orgId]/invites/route";
import { DELETE as revokeInviteDelete } from "../src/app/api/orgs/[orgId]/invites/[inviteId]/route";
import { auth } from "../src/lib/auth";
import { db, readDb } from "../src/db";
import * as emailModule from "../src/lib/email";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbChain = {
  from: (table?: unknown) => MockDbChain;
  innerJoin: (table?: unknown, condition?: unknown) => MockDbChain;
  where: (condition?: unknown) => Promise<unknown[]> & MockDbChain;
  limit: (n: number) => Promise<unknown[]>;
  values: (vals?: unknown) => MockDbChain;
  onConflictDoUpdate: (config?: unknown) => MockDbChain;
  returning: (fields?: unknown) => Promise<unknown[]>;
  set: (vals?: unknown) => MockDbChain;
};

type MockDbClient = {
  select: (fields?: unknown) => MockDbChain;
  insert: (table?: unknown) => MockDbChain;
  update: (table?: unknown) => MockDbChain;
  delete: (table?: unknown) => MockDbChain;
};
const dbMock = db as unknown as MockDbClient;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testInviteId = "c1111111-1111-1111-1111-111111111111";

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
  id: "sess_invite_test_123",
  userId: testUserId,
  token: "valid_invite_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Invite-Tester/1.0",
};

describe("Task 68: Team Invitation and Role Management API", () => {
  let auditDestinationsSpy: ReturnType<typeof spyOn>;

  let transactionSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    transactionSpy = spyOn(db, "transaction").mockImplementation(async (callback) =>
      callback(db as unknown as Parameters<typeof callback>[0])
    );
    auditDestinationsSpy = spyOn(readDb, "select").mockImplementation((() => ({
      from: () => ({ where: async () => [] }),
    })) as never);
  });

  afterEach(() => {
    transactionSpy.mockRestore();
    auditDestinationsSpy.mockRestore();
  });

  describe("POST /api/orgs/[orgId]/invites", () => {
    it("returns 401 Unauthorized if caller is unauthenticated", async () => {
      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/invites`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "invitee@devorbit.com", role: "contributor" }),
      });

      const res = await createInvitePost(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });
      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toContain("Unauthorized");
    });

    it("returns 403 Forbidden if caller has contributor or viewer role (maintainer/owner required)", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      // RBAC check: caller is contributor
      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "contributor" }],
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/invites`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: "invitee@devorbit.com", role: "viewer" }),
        });

        const res = await createInvitePost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(403);
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("The Privilege Escalation Test: rejects maintainer attempting to invite with owner role (403 Forbidden)", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      // RBAC check: caller is maintainer
      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
              }),
            }),
          }) as unknown as MockDbChain
      );

      const insertSpy = spyOn(dbMock, "insert");

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/invites`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: "newowner@devorbit.com", role: "owner" }),
        });

        const res = await createInvitePost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(403);
        const data = await res.json();
        expect(data.error).toContain("Maintainers cannot assign the owner role");
        expect(insertSpy).not.toHaveBeenCalled();
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
        insertSpy.mockRestore();
      }
    });

    it("returns 400 Bad Request on invalid request body / malformed email format", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner" }],
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/invites`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: "invalid-email-string", role: "contributor" }),
        });

        const res = await createInvitePost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toContain("Validation failed");
        expect(data.details.email).toBeDefined();
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("returns 409 Conflict if email belongs to an already active organization member", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      let selectCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // 1. RBAC check: owner
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        if (selectCount === 2) {
          // 2. Org check: org exists
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ id: testOrgId, name: "Acme Corp" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        // 3. Existing member check: active member found!
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [{ id: "membership_existing_123" }],
              }),
            }),
          }),
        } as unknown as MockDbChain;
      });

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/invites`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: "Existing.User@DevOrbit.com", role: "contributor" }),
        });

        const res = await createInvitePost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(409);
        const data = await res.json();
        expect(data.error).toContain("User is already a member of this organization");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("creates a new invitation with normalized email, secure token, 7-day expiry and triggers email", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      let selectCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // 1. RBAC check: maintainer
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        if (selectCount === 2) {
          // 2. Org check: Acme Corp
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ id: testOrgId, name: "Acme Corp" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        // 3. Existing member check: none
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [],
              }),
            }),
          }),
        } as unknown as MockDbChain;
      });

      const mockCreatedInvite = {
        id: testInviteId,
        orgId: testOrgId,
        email: "alice@example.com",
        role: "contributor",
        token: "f".repeat(64),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        createdAt: new Date(),
      };

      let insertedValues: Record<string, unknown> | null = null;
      const insertSpy = spyOn(dbMock, "insert").mockImplementation(
        () =>
          ({
            values: (vals: Record<string, unknown>) => {
              if (!insertedValues) insertedValues = vals;
              return {
                onConflictDoUpdate: () => ({
                  returning: async () => [mockCreatedInvite],
                }),
                returning: async () => [{ id: "mock_audit_id" }],
              };
            },
          }) as unknown as MockDbChain
      );

      const emailSpy = spyOn(emailModule, "sendInviteEmail").mockResolvedValueOnce({
        success: true,
        messageId: "mock_123",
      });

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/invites`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: "  Alice@Example.COM  ", role: "contributor" }),
        });

        const res = await createInvitePost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(201);
        const data = await res.json();
        expect(data.id).toBe(testInviteId);
        expect(data.email).toBe("alice@example.com");
        expect(data.role).toBe("contributor");
        expect(data.token).toBeDefined();
        expect(data.token.length).toBe(64);

        // Verify normalized email was passed to DB insert and email stub
        const recordedValues = insertedValues as Record<string, unknown> | null;
        expect(recordedValues).not.toBeNull();
        expect(recordedValues?.email).toBe("alice@example.com");
        expect(emailSpy).toHaveBeenCalledWith(
          "alice@example.com",
          "Acme Corp",
          recordedValues?.token
        );
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
        insertSpy.mockRestore();
        emailSpy.mockRestore();
      }
    });

    it("handles duplicate invite by refreshing token and expiry date (Upsert flow)", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      let selectCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // RBAC check: owner
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        if (selectCount === 2) {
          // Org lookup
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ id: testOrgId, name: "Acme Corp" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        // Existing member check: none
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [],
              }),
            }),
          }),
        } as unknown as MockDbChain;
      });

      const mockRefreshedInvite = {
        id: testInviteId,
        orgId: testOrgId,
        email: "alice@example.com",
        role: "maintainer",
        token: "e".repeat(64),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        createdAt: new Date(),
      };

      const insertSpy = spyOn(dbMock, "insert").mockImplementation(
        () =>
          ({
            values: () => ({
              onConflictDoUpdate: () => ({
                returning: async () => [mockRefreshedInvite],
              }),
              returning: async () => [{ id: "mock_audit_id" }],
            }),
          }) as unknown as MockDbChain
      );

      const emailSpy = spyOn(emailModule, "sendInviteEmail").mockResolvedValueOnce({
        success: true,
      });

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/invites`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: "alice@example.com", role: "maintainer" }),
        });

        const res = await createInvitePost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(201);
        const data = await res.json();
        expect(data.role).toBe("maintainer");
        expect(data.token).toBe("e".repeat(64));
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
        insertSpy.mockRestore();
        emailSpy.mockRestore();
      }
    });

    it("enforces max 50 invites per org per day with 429 Too Many Requests", async () => {
      const { resetRateLimitStore } = await import("../src/lib/rate-limit");
      resetRateLimitStore();

      const sendOneInvite = async (email: string) => {
        const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
          user: mockAuthUser,
          session: mockAuthSession,
        });

        let selectCount = 0;
        const selectSpy = spyOn(dbMock, "select").mockImplementation(() => {
          selectCount++;
          if (selectCount === 1) {
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [{ orgId: testOrgId, role: "owner" }],
                }),
              }),
            } as unknown as MockDbChain;
          }
          if (selectCount === 2) {
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [{ id: testOrgId, name: "Acme Corp" }],
                }),
              }),
            } as unknown as MockDbChain;
          }
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({
                  limit: async () => [],
                }),
              }),
            }),
          } as unknown as MockDbChain;
        });

        const insertSpy = spyOn(dbMock, "insert").mockImplementation(
          () =>
            ({
              values: () => ({
                onConflictDoUpdate: () => ({
                  returning: async () => [
                    {
                      id: testInviteId,
                      orgId: testOrgId,
                      email,
                      role: "viewer",
                      token: "f".repeat(64),
                      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
                      createdAt: new Date(),
                    },
                  ],
                }),
                returning: async () => [{ id: "mock_audit_id" }],
              }),
            }) as unknown as MockDbChain
        );

        const emailSpy = spyOn(emailModule, "sendInviteEmail").mockResolvedValue({
          success: true,
          messageId: "mock_123",
        });

        try {
          const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/invites`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ email, role: "viewer" }),
          });
          return await createInvitePost(req, {
            params: Promise.resolve({ orgId: testOrgId }),
          });
        } finally {
          getSessionSpy.mockRestore();
          selectSpy.mockRestore();
          insertSpy.mockRestore();
          emailSpy.mockRestore();
        }
      };

      for (let i = 0; i < 50; i++) {
        const res = await sendOneInvite(`teammate${i}@example.com`);
        expect(res.status).toBe(201);
      }

      const limited = await sendOneInvite("teammate51@example.com");
      expect(limited.status).toBe(429);
      const data = await limited.json();
      expect(data.error).toContain("Too many invitations");

      resetRateLimitStore();
    });
  });

  describe("GET /api/orgs/[orgId]/invites", () => {
    it("returns 401 Unauthorized if caller is unauthenticated", async () => {
      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/invites`);
      const res = await listInvitesGet(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });
      expect(res.status).toBe(401);
    });

    it("returns 403 Forbidden for viewer or contributor roles", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "viewer" }],
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/invites`);
        const res = await listInvitesGet(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(403);
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("returns list of invites with derived is_expired flag and tenant isolation", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const activeExpiry = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
      const expiredExpiry = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

      const mockDbInvites = [
        {
          id: "inv_1",
          orgId: testOrgId,
          email: "active@example.com",
          role: "contributor",
          token: "tok_active",
          expiresAt: activeExpiry,
          createdAt: new Date(),
        },
        {
          id: "inv_2",
          orgId: testOrgId,
          email: "expired@example.com",
          role: "viewer",
          token: "tok_expired",
          expiresAt: expiredExpiry,
          createdAt: new Date(),
        },
      ];

      let selectCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // RBAC check: maintainer
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        // Invites list query
        return {
          from: () => ({
            where: async () => mockDbInvites,
          }),
        } as unknown as MockDbChain;
      });

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/invites`);
        const res = await listInvitesGet(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(Array.isArray(data)).toBe(true);
        expect(data.length).toBe(2);

        expect(data[0].id).toBe("inv_1");
        expect(data[0].email).toBe("active@example.com");
        expect(data[0].is_expired).toBe(false);

        expect(data[1].id).toBe("inv_2");
        expect(data[1].email).toBe("expired@example.com");
        expect(data[1].is_expired).toBe(true);
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });
  });

  describe("DELETE /api/orgs/[orgId]/invites/[inviteId]", () => {
    it("returns 401 Unauthorized if unauthenticated", async () => {
      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/invites/${testInviteId}`,
        { method: "DELETE" }
      );
      const res = await revokeInviteDelete(req, {
        params: Promise.resolve({ orgId: testOrgId, inviteId: testInviteId }),
      });
      expect(res.status).toBe(401);
    });

    it("returns 403 Forbidden for non-maintainers", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "contributor" }],
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/invites/${testInviteId}`,
          { method: "DELETE" }
        );
        const res = await revokeInviteDelete(req, {
          params: Promise.resolve({ orgId: testOrgId, inviteId: testInviteId }),
        });
        expect(res.status).toBe(403);
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("returns 400 Bad Request on invalid inviteId format", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/invites/invalid-uuid`,
          { method: "DELETE" }
        );
        const res = await revokeInviteDelete(req, {
          params: Promise.resolve({ orgId: testOrgId, inviteId: "invalid-uuid" }),
        });
        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toContain("Invalid invitation ID format");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("returns 404 Not Found if invitation does not exist in the specified org (Tenant Isolation)", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
              }),
            }),
          }) as unknown as MockDbChain
      );

      // Delete query returning empty array (no matching record for this orgId & inviteId)
      const deleteSpy = spyOn(dbMock, "delete").mockImplementationOnce(
        () =>
          ({
            where: () => ({
              returning: async () => [],
            }),
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/invites/${testInviteId}`,
          { method: "DELETE" }
        );
        const res = await revokeInviteDelete(req, {
          params: Promise.resolve({ orgId: testOrgId, inviteId: testInviteId }),
        });
        expect(res.status).toBe(404);
        const data = await res.json();
        expect(data.error).toContain("Invitation not found in this organization");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
        deleteSpy.mockRestore();
      }
    });

    it("successfully revokes an invitation and returns 200 OK", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner" }],
              }),
            }),
          }) as unknown as MockDbChain
      );

      const deleteSpy = spyOn(dbMock, "delete").mockImplementationOnce(
        () =>
          ({
            where: () => ({
              returning: async () => [{ id: testInviteId }],
            }),
          }) as unknown as MockDbChain
      );

      const insertSpy = spyOn(dbMock, "insert").mockImplementation(
        () =>
          ({
            values: () => ({
              returning: async () => [{ id: "mock_audit_id" }],
            }),
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/invites/${testInviteId}`,
          { method: "DELETE" }
        );
        const res = await revokeInviteDelete(req, {
          params: Promise.resolve({ orgId: testOrgId, inviteId: testInviteId }),
        });
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.success).toBe(true);
        expect(data.message).toContain("revoked successfully");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
        deleteSpy.mockRestore();
        insertSpy.mockRestore();
      }
    });
  });
});
