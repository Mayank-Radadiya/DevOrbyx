import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { POST as createOrgPost, GET as listOrgsGet } from "../src/app/api/orgs/route";
import {
  POST as addMemberPost,
  GET as listMembersGet,
} from "../src/app/api/orgs/[orgId]/members/route";
import {
  PATCH as updateMemberPatch,
  DELETE as removeMemberDelete,
} from "../src/app/api/orgs/[orgId]/members/[userId]/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";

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
  returning: () => Promise<unknown[]>;
  set: (vals?: unknown) => MockDbChain;
};

type MockDbClient = {
  select: (fields?: unknown) => MockDbChain;
  insert: (table?: unknown) => MockDbChain;
  update: (table?: unknown) => MockDbChain;
  delete: (table?: unknown) => MockDbChain;
  transaction: <T>(cb: (tx: MockDbClient) => Promise<T>) => Promise<T>;
};
const dbMock = db as unknown as MockDbClient;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testUser2Id = "a2222222-2222-2222-2222-222222222222";
const testUser3Id = "a3333333-3333-3333-3333-333333333333";
const testOrgId = "b1111111-1111-1111-1111-111111111111";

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
  id: "sess_org_test_123",
  userId: testUserId,
  token: "valid_org_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Org-Tester/1.0",
};

let defaultInsertSpy: ReturnType<typeof spyOn>;

beforeEach(() => {
  defaultInsertSpy = spyOn(dbMock, "insert").mockImplementation(
    () =>
      ({
        values: () => ({
          returning: async () => [{ id: "mock_audit_id" }],
        }),
      }) as unknown as MockDbChain
  );
});

afterEach(() => {
  defaultInsertSpy.mockRestore();
});

describe("Task 1: Organization Creation & Multi-Tenancy Architecture", () => {
  describe("POST /api/orgs", () => {
    it("returns 401 Unauthorized if caller is unauthenticated", async () => {
      const req = new NextRequest("http://localhost:3000/api/orgs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Acme Corp", slug: "acme-corp" }),
      });

      const res = await createOrgPost(req);
      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toContain("Unauthorized");
    });

    it("returns 400 Bad Request when request body fails Zod schema validation", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      try {
        const req = new NextRequest("http://localhost:3000/api/orgs", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: "A", slug: "INVALID SLUG!" }),
        });

        const res = await createOrgPost(req);
        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toBeDefined();
      } finally {
        getSessionSpy.mockRestore();
      }
    });

    it("creates organization and owner membership atomically returning 201 Created", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const mockOrg = {
        id: testOrgId,
        name: "Acme Engineering",
        slug: "acme-engineering",
        githubInstallationId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const txSpy = spyOn(dbMock, "transaction").mockImplementationOnce(async (callback) => {
        const txMockClient = {
          insert: () => ({
            values: () => ({
              returning: async () => [mockOrg],
            }),
          }),
          update: () => ({
            set: () => ({
              where: () => Promise.resolve(),
            }),
          }),
        } as unknown as MockDbClient;
        return callback(txMockClient);
      });

      try {
        const req = new NextRequest("http://localhost:3000/api/orgs", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: "Acme Engineering", slug: "acme-engineering" }),
        });

        const res = await createOrgPost(req);
        expect(res.status).toBe(201);
        const data = await res.json();
        expect(data.id).toBe(testOrgId);
        expect(data.name).toBe("Acme Engineering");
        expect(data.slug).toBe("acme-engineering");
        expect(data.role).toBe("owner");
      } finally {
        getSessionSpy.mockRestore();
        txSpy.mockRestore();
      }
    });

    it("returns 409 Conflict if organization slug is already taken (Postgres code 23505)", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const duplicateError = Object.assign(
        new Error("duplicate key value violates unique constraint 'orgs_slug_unique'"),
        { code: "23505" }
      );

      const txSpy = spyOn(dbMock, "transaction").mockRejectedValueOnce(duplicateError);

      try {
        const req = new NextRequest("http://localhost:3000/api/orgs", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: "Acme Engineering", slug: "acme-engineering" }),
        });

        const res = await createOrgPost(req);
        expect(res.status).toBe(409);
        const data = await res.json();
        expect(data.error).toContain("already exists");
      } finally {
        getSessionSpy.mockRestore();
        txSpy.mockRestore();
      }
    });
  });

  describe("GET /api/orgs", () => {
    it("returns 401 Unauthorized if unauthenticated", async () => {
      const req = new NextRequest("http://localhost:3000/api/orgs");
      const res = await listOrgsGet(req);
      expect(res.status).toBe(401);
    });

    it("returns array of organizations the caller belongs to with active role", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const mockUserOrgs = [
        {
          id: testOrgId,
          name: "Acme Engineering",
          slug: "acme-engineering",
          githubInstallationId: null,
          role: "owner",
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ];

      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              innerJoin: () => ({
                where: async () => mockUserOrgs,
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest("http://localhost:3000/api/orgs");
        const res = await listOrgsGet(req);
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(Array.isArray(data)).toBe(true);
        expect(data.length).toBe(1);
        expect(data[0].id).toBe(testOrgId);
        expect(data[0].role).toBe("owner");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });
  });
});

describe("Task 2: Org Members List & Add API (/api/orgs/[orgId]/members)", () => {
  describe("POST /api/orgs/[orgId]/members", () => {
    it("rejects unauthenticated requests with 401", async () => {
      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/members`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ identifier: "octocat", role: "contributor" }),
      });

      const res = await addMemberPost(req, { params: Promise.resolve({ orgId: testOrgId }) });
      expect(res.status).toBe(401);
    });

    it("rejects contributors with 403 Forbidden on add member endpoint", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      // Role check: contributor trying to access maintainer-required endpoint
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
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/members`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ identifier: "octocat", role: "viewer" }),
        });

        const res = await addMemberPost(req, { params: Promise.resolve({ orgId: testOrgId }) });
        expect(res.status).toBe(403);
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("prevents maintainer from escalating someone to owner (Escalation Defense)", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      // Role check: caller is maintainer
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
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/members`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ identifier: "octocat", role: "owner" }),
        });

        const res = await addMemberPost(req, { params: Promise.resolve({ orgId: testOrgId }) });
        expect(res.status).toBe(403);
        const data = await res.json();
        expect(data.error).toContain("Maintainers cannot assign the owner role");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("returns 404 when target user has never signed in (not found in users table)", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      let callCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(
        () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => {
                  callCount++;
                  if (callCount === 1) {
                    // 1. RBAC check for caller -> owner
                    return [{ orgId: testOrgId, role: "owner" }];
                  }
                  // 2. User lookup for target -> not found
                  return [];
                },
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/members`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ identifier: "non_existent_user", role: "contributor" }),
        });

        const res = await addMemberPost(req, { params: Promise.resolve({ orgId: testOrgId }) });
        expect(res.status).toBe(404);
        const data = await res.json();
        expect(data.error).toContain("User not found");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("returns 409 Conflict if target user is already a member of the org", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const mockTargetUser = {
        id: testUser2Id,
        githubUsername: "octocat_target",
        email: "target@devorbit.com",
        avatarUrl: null,
      };

      let callCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(
        () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => {
                  callCount++;
                  if (callCount === 1) return [{ orgId: testOrgId, role: "owner" }]; // RBAC check
                  if (callCount === 2) return [mockTargetUser]; // User lookup
                  return [{ id: "mem_existing_123" }]; // Existing membership check -> found!
                },
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/members`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ identifier: "octocat_target", role: "contributor" }),
        });

        const res = await addMemberPost(req, { params: Promise.resolve({ orgId: testOrgId }) });
        expect(res.status).toBe(409);
        const data = await res.json();
        expect(data.error).toContain("already a member");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("successfully adds new member and returns 201 Created", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const mockTargetUser = {
        id: testUser2Id,
        githubUsername: "octocat_target",
        email: "target@devorbit.com",
        avatarUrl: "https://github.com/target.png",
      };

      let selectCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(
        () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => {
                  selectCount++;
                  if (selectCount === 1) return [{ orgId: testOrgId, role: "owner" }]; // RBAC
                  if (selectCount === 2) return [mockTargetUser]; // User lookup
                  return []; // Existing membership -> none
                },
              }),
            }),
          }) as unknown as MockDbChain
      );

      const mockNewMembership = {
        id: "mem_new_456",
        orgId: testOrgId,
        userId: testUser2Id,
        role: "contributor",
        createdAt: new Date(),
      };

      let memberInserted = false;
      const insertSpy = spyOn(dbMock, "insert").mockImplementation(
        () =>
          ({
            values: () => {
              if (!memberInserted) {
                memberInserted = true;
                return {
                  returning: async () => [mockNewMembership],
                };
              }
              return {
                returning: async () => [{ id: "mock_audit_id" }],
              };
            },
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/members`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ identifier: "octocat_target", role: "contributor" }),
        });

        const res = await addMemberPost(req, { params: Promise.resolve({ orgId: testOrgId }) });
        expect(res.status).toBe(201);
        const data = await res.json();
        expect(data.id).toBe("mem_new_456");
        expect(data.userId).toBe(testUser2Id);
        expect(data.role).toBe("contributor");
        expect(data.user.githubUsername).toBe("octocat_target");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
        insertSpy.mockRestore();
      }
    });
  });

  describe("GET /api/orgs/[orgId]/members", () => {
    it("returns list of org members for any viewer/member", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const mockMembersList = [
        {
          id: "mem_1",
          orgId: testOrgId,
          userId: testUserId,
          role: "owner",
          createdAt: new Date(),
          updatedAt: new Date(),
          user: {
            id: testUserId,
            githubUsername: "octodev",
            email: "developer@devorbit.com",
            avatarUrl: "https://github.com/octodev.png",
          },
        },
      ];

      let selectCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // RBAC check: viewer
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "viewer" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        // Members list query
        return {
          from: () => ({
            innerJoin: () => ({
              where: async () => mockMembersList,
            }),
          }),
        } as unknown as MockDbChain;
      });

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/members`);
        const res = await listMembersGet(req, { params: Promise.resolve({ orgId: testOrgId }) });

        expect(res.status).toBe(200);
        const data = await res.json();
        expect(Array.isArray(data)).toBe(true);
        expect(data.length).toBe(1);
        expect(data[0].role).toBe("owner");
        expect(data[0].user.githubUsername).toBe("octodev");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });
  });
});

describe("Task 3: Update Role & Remove Member API (/api/orgs/[orgId]/members/[userId])", () => {
  describe("PATCH /api/orgs/[orgId]/members/[userId]", () => {
    it("rejects contributors with 403 Forbidden on update role endpoint", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      // RBAC check: contributor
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
          `http://localhost:3000/api/orgs/${testOrgId}/members/${testUser2Id}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ role: "viewer" }),
          }
        );

        const res = await updateMemberPatch(req, {
          params: Promise.resolve({ orgId: testOrgId, userId: testUser2Id }),
        });
        expect(res.status).toBe(403);
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("rejects maintainers with 403 Forbidden when attempting to assign owner role (Escalation Defense)", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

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
        // Target lookup: target is contributor
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ id: "mem_contrib", role: "contributor", userId: testUser2Id }],
            }),
          }),
        } as unknown as MockDbChain;
      });

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/members/${testUser2Id}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ role: "owner" }),
          }
        );

        const res = await updateMemberPatch(req, {
          params: Promise.resolve({ orgId: testOrgId, userId: testUser2Id }),
        });
        expect(res.status).toBe(403);
        const data = await res.json();
        expect(data.error).toContain("Maintainers cannot assign the owner role");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("rejects maintainers with 403 Forbidden when attempting to modify an owner", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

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
        // Target lookup: target is owner
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ id: "mem_owner", role: "owner", userId: testUser2Id }],
            }),
          }),
        } as unknown as MockDbChain;
      });

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/members/${testUser2Id}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ role: "contributor" }),
          }
        );

        const res = await updateMemberPatch(req, {
          params: Promise.resolve({ orgId: testOrgId, userId: testUser2Id }),
        });
        expect(res.status).toBe(403);
        const data = await res.json();
        expect(data.error).toContain("Maintainers cannot modify organization owners");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("allows maintainers to update role of contributor to viewer", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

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
        // Target lookup: target is contributor
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ id: "mem_contrib", role: "contributor", userId: testUser2Id }],
            }),
          }),
        } as unknown as MockDbChain;
      });

      const updateSpy = spyOn(dbMock, "update").mockImplementationOnce(
        () =>
          ({
            set: () => ({
              where: () => ({
                returning: async () => [
                  {
                    id: "mem_contrib",
                    orgId: testOrgId,
                    userId: testUser2Id,
                    role: "viewer",
                    updatedAt: new Date(),
                  },
                ],
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/members/${testUser2Id}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ role: "viewer" }),
          }
        );

        const res = await updateMemberPatch(req, {
          params: Promise.resolve({ orgId: testOrgId, userId: testUser2Id }),
        });
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.role).toBe("viewer");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
        updateSpy.mockRestore();
      }
    });

    it("returns 400 Bad Request if demoting the last owner of the organization", async () => {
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
          // Target member lookup: current role is owner
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ id: "mem_owner", role: "owner", userId: testUserId }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        // Owner count query: only 1 owner exists
        return {
          from: () => ({
            where: async () => [{ id: "mem_owner" }],
          }),
        } as unknown as MockDbChain;
      });

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/members/${testUserId}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ role: "maintainer" }),
          }
        );

        const res = await updateMemberPatch(req, {
          params: Promise.resolve({ orgId: testOrgId, userId: testUserId }),
        });
        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toContain("Cannot demote the last owner");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("allows demoting an owner when multiple owners exist", async () => {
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
          // Target member lookup
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ id: "mem_owner_2", role: "owner", userId: testUser2Id }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        // Owner count query: 2 owners exist
        return {
          from: () => ({
            where: async () => [{ id: "mem_owner_1" }, { id: "mem_owner_2" }],
          }),
        } as unknown as MockDbChain;
      });

      const updateSpy = spyOn(dbMock, "update").mockImplementationOnce(
        () =>
          ({
            set: () => ({
              where: () => ({
                returning: async () => [
                  {
                    id: "mem_owner_2",
                    orgId: testOrgId,
                    userId: testUser2Id,
                    role: "maintainer",
                    updatedAt: new Date(),
                  },
                ],
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/members/${testUser2Id}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ role: "maintainer" }),
          }
        );

        const res = await updateMemberPatch(req, {
          params: Promise.resolve({ orgId: testOrgId, userId: testUser2Id }),
        });
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.role).toBe("maintainer");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
        updateSpy.mockRestore();
      }
    });
  });

  describe("DELETE /api/orgs/[orgId]/members/[userId] (The Last Owner Test & Removal)", () => {
    it("returns 403 Forbidden if maintainer attempts to remove an owner", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      let selectCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // RBAC check: caller is maintainer
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        // Target lookup: target is owner
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ id: "mem_owner", role: "owner", userId: testUser2Id }],
            }),
          }),
        } as unknown as MockDbChain;
      });

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/members/${testUser2Id}`,
          {
            method: "DELETE",
          }
        );

        const res = await removeMemberDelete(req, {
          params: Promise.resolve({ orgId: testOrgId, userId: testUser2Id }),
        });
        expect(res.status).toBe(403);
        const data = await res.json();
        expect(data.error).toContain("Maintainers cannot remove organization owners");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("The Last Owner Test: returns 400 Bad Request when attempting to remove the last owner", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      let selectCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // RBAC check: caller is owner
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        if (selectCount === 2) {
          // Target lookup: target is owner
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ id: "mem_self_owner", role: "owner", userId: testUserId }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        // Owner count: 1
        return {
          from: () => ({
            where: async () => [{ id: "mem_self_owner" }],
          }),
        } as unknown as MockDbChain;
      });

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/members/${testUserId}`,
          {
            method: "DELETE",
          }
        );

        const res = await removeMemberDelete(req, {
          params: Promise.resolve({ orgId: testOrgId, userId: testUserId }),
        });
        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toContain("Cannot remove the last owner of the organization");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("The Last Owner Test: successfully removes an owner when 2+ owners exist in the org", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      let selectCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // RBAC check: caller is owner
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        if (selectCount === 2) {
          // Target lookup: target is owner
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ id: "mem_owner_2", role: "owner", userId: testUser2Id }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        // Owner count: 2 owners exist
        return {
          from: () => ({
            where: async () => [{ id: "mem_owner_1" }, { id: "mem_owner_2" }],
          }),
        } as unknown as MockDbChain;
      });

      const deleteSpy = spyOn(dbMock, "delete").mockImplementationOnce(
        () =>
          ({
            where: async () => [{ id: "mem_owner_2" }],
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/members/${testUser2Id}`,
          {
            method: "DELETE",
          }
        );

        const res = await removeMemberDelete(req, {
          params: Promise.resolve({ orgId: testOrgId, userId: testUser2Id }),
        });
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.success).toBe(true);
        expect(data.message).toContain("removed successfully");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
        deleteSpy.mockRestore();
      }
    });

    it("allows maintainer to remove a contributor or viewer", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      let selectCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // RBAC: caller is maintainer
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        // Target: contributor
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ id: "mem_contrib", role: "contributor", userId: testUser3Id }],
            }),
          }),
        } as unknown as MockDbChain;
      });

      const deleteSpy = spyOn(dbMock, "delete").mockImplementationOnce(
        () =>
          ({
            where: async () => [{ id: "mem_contrib" }],
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/members/${testUser3Id}`,
          {
            method: "DELETE",
          }
        );

        const res = await removeMemberDelete(req, {
          params: Promise.resolve({ orgId: testOrgId, userId: testUser3Id }),
        });
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.success).toBe(true);
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
        deleteSpy.mockRestore();
      }
    });
  });
});
