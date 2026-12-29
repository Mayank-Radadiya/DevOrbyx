import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import {
  PATCH as updateMemberRolePatch,
  DELETE as removeMemberDelete,
} from "../src/app/api/orgs/[orgId]/members/[userId]/route";
import { auth } from "../src/lib/auth";
import { db, orgs } from "../src/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbChain = {
  from: (table?: unknown) => MockDbChain;
  innerJoin: (table?: unknown, condition?: unknown) => MockDbChain;
  where: (condition?: unknown) => Promise<unknown[]> & MockDbChain;
  limit: (n: number) => Promise<unknown[]>;
  set: (vals?: unknown) => MockDbChain;
  returning: () => Promise<unknown[]>;
  values: (vals?: unknown) => MockDbChain;
};

type MockDbClient = {
  select: (fields?: unknown) => MockDbChain;
  update: (table?: unknown) => MockDbChain;
  delete: (table?: unknown) => MockDbChain;
  insert: (table?: unknown) => MockDbChain;
  transaction: <T>(cb: (tx: MockDbClient) => Promise<T>) => Promise<T>;
};
const dbMock = db as unknown as MockDbClient;

const testOwnerUserId = "11111111-1111-1111-1111-111111111111";
const testMaintainerUserId = "22222222-2222-2222-2222-222222222222";
const testContributorUserId = "33333333-3333-3333-3333-333333333333";
const testViewerUserId = "44444444-4444-4444-4444-444444444444";
const testSecondOwnerUserId = "55555555-5555-5555-5555-555555555555";
const testOrgId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

const mockAuthOwnerUser = {
  id: testOwnerUserId,
  email: "owner@devorbit.com",
  name: "octo-owner",
  avatarUrl: "https://github.com/octo-owner.png",
  githubId: "1111",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthMaintainerUser = {
  id: testMaintainerUserId,
  email: "maintainer@devorbit.com",
  name: "octo-maintainer",
  avatarUrl: "https://github.com/octo-maintainer.png",
  githubId: "2222",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_test_123",
  userId: testOwnerUserId,
  token: "valid_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Bun-Test/1.0",
};

describe("Task 71: Active Member Role Management & Removal API Suite", () => {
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
    activeSpies.push(
      spyOn(dbMock, "transaction").mockImplementation(async (run) =>
        run({
          ...dbMock,
          update: (table) => dbMock.update(table),
          delete: (table) => dbMock.delete(table),
          select: (fields) => {
            if ((fields as { id?: unknown } | undefined)?.id === orgs.id) {
              return {
                from: () => ({ where: () => ({ for: async () => [{ id: testOrgId }] }) }),
              } as unknown as MockDbChain;
            }
            return dbMock.select(fields);
          },
        })
      )
    );
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  describe("PATCH /api/orgs/[orgId]/members/[userId] — Update Member Role", () => {
    it("returns 401 Unauthorized if caller is unauthenticated", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
      activeSpies.push(authSpy);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/members/${testContributorUserId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ role: "viewer" }),
        }
      );

      const res = await updateMemberRolePatch(req, {
        params: Promise.resolve({ orgId: testOrgId, userId: testContributorUserId }),
      });

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toContain("Unauthorized");
    });

    it("returns 403 Forbidden if caller is a viewer or contributor", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { ...mockAuthOwnerUser, id: testContributorUserId },
        session: mockAuthSession,
      });
      activeSpies.push(authSpy);

      const dbSpy = spyOn(dbMock, "select").mockImplementationOnce(() => {
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "contributor" }],
            }),
          }),
        } as unknown as MockDbChain;
      });
      activeSpies.push(dbSpy);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/members/${testViewerUserId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ role: "contributor" }),
        }
      );

      const res = await updateMemberRolePatch(req, {
        params: Promise.resolve({ orgId: testOrgId, userId: testViewerUserId }),
      });

      expect(res.status).toBe(403);
    });

    it("returns 400 Bad Request on invalid userId UUID format", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthOwnerUser,
        session: mockAuthSession,
      });
      activeSpies.push(authSpy);

      const dbSpy = spyOn(dbMock, "select").mockImplementationOnce(() => {
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "owner" }],
            }),
          }),
        } as unknown as MockDbChain;
      });
      activeSpies.push(dbSpy);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/members/not-a-valid-uuid`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ role: "maintainer" }),
        }
      );

      const res = await updateMemberRolePatch(req, {
        params: Promise.resolve({ orgId: testOrgId, userId: "not-a-valid-uuid" }),
      });

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("Invalid target user ID");
    });

    it("returns 400 Bad Request on invalid role value in payload", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthOwnerUser,
        session: mockAuthSession,
      });
      activeSpies.push(authSpy);

      const dbSpy = spyOn(dbMock, "select").mockImplementationOnce(() => {
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "owner" }],
            }),
          }),
        } as unknown as MockDbChain;
      });
      activeSpies.push(dbSpy);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/members/${testContributorUserId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ role: "superadmin" }),
        }
      );

      const res = await updateMemberRolePatch(req, {
        params: Promise.resolve({ orgId: testOrgId, userId: testContributorUserId }),
      });

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toBe("Validation failed");
    });

    it("returns 404 Not Found if target user is not a member of the organization", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthOwnerUser,
        session: mockAuthSession,
      });
      activeSpies.push(authSpy);

      let selectCount = 0;
      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount <= 2) {
          // RBAC check
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        // Target membership lookup: not found
        return {
          from: () => ({
            where: () => ({
              limit: async () => [],
            }),
          }),
        } as unknown as MockDbChain;
      });
      activeSpies.push(dbSpy);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/members/${testContributorUserId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ role: "maintainer" }),
        }
      );

      const res = await updateMemberRolePatch(req, {
        params: Promise.resolve({ orgId: testOrgId, userId: testContributorUserId }),
      });

      expect(res.status).toBe(404);
      const data = await res.json();
      expect(data.error).toContain("Member not found");
    });

    it("Escalation Defense: rejects maintainer attempting to assign owner role (403 Forbidden)", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthMaintainerUser,
        session: mockAuthSession,
      });
      activeSpies.push(authSpy);

      let selectCount = 0;
      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount <= 2) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        return {
          from: () => ({
            where: () => ({
              limit: async () => [
                { id: "mem_contrib", role: "contributor", userId: testContributorUserId },
              ],
            }),
          }),
        } as unknown as MockDbChain;
      });
      activeSpies.push(dbSpy);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/members/${testContributorUserId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ role: "owner" }),
        }
      );

      const res = await updateMemberRolePatch(req, {
        params: Promise.resolve({ orgId: testOrgId, userId: testContributorUserId }),
      });

      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error).toContain("Maintainers cannot assign the owner role");
    });

    it("Target Hierarchy Defense: rejects maintainer attempting to modify an owner (403 Forbidden)", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthMaintainerUser,
        session: mockAuthSession,
      });
      activeSpies.push(authSpy);

      let selectCount = 0;
      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount <= 2) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ id: "mem_owner", role: "owner", userId: testOwnerUserId }],
            }),
          }),
        } as unknown as MockDbChain;
      });
      activeSpies.push(dbSpy);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/members/${testOwnerUserId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ role: "maintainer" }),
        }
      );

      const res = await updateMemberRolePatch(req, {
        params: Promise.resolve({ orgId: testOrgId, userId: testOwnerUserId }),
      });

      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error).toContain("Maintainers cannot modify organization owners");
    });

    it("The Last Owner Rule: blocks demoting the sole owner of the org (400 Bad Request)", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthOwnerUser,
        session: mockAuthSession,
      });
      activeSpies.push(authSpy);

      let selectCount = 0;
      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount <= 2) {
          // Caller role: owner
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        if (selectCount === 3) {
          // Target member: owner
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ id: "mem_owner", role: "owner", userId: testOwnerUserId }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        // Owner count query: only 1 owner
        return {
          from: () => ({
            where: () => ({ limit: async () => [{ id: "mem_owner" }] }),
          }),
        } as unknown as MockDbChain;
      });
      activeSpies.push(dbSpy);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/members/${testOwnerUserId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ role: "maintainer" }),
        }
      );

      const res = await updateMemberRolePatch(req, {
        params: Promise.resolve({ orgId: testOrgId, userId: testOwnerUserId }),
      });

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("Cannot demote the last owner");
    });

    it("allows Owner to promote a maintainer to owner (200 OK)", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthOwnerUser,
        session: mockAuthSession,
      });
      activeSpies.push(authSpy);

      let selectCount = 0;
      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount <= 2) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        return {
          from: () => ({
            where: () => ({
              limit: async () => [
                { id: "mem_maint", role: "maintainer", userId: testMaintainerUserId },
              ],
            }),
          }),
        } as unknown as MockDbChain;
      });
      activeSpies.push(dbSpy);

      const updateSpy = spyOn(dbMock, "update").mockImplementationOnce(() => {
        return {
          set: () => ({
            where: () => ({
              returning: async () => [
                {
                  id: "mem_maint",
                  orgId: testOrgId,
                  userId: testMaintainerUserId,
                  role: "owner",
                  updatedAt: new Date(),
                },
              ],
            }),
          }),
        } as unknown as MockDbChain;
      });
      activeSpies.push(updateSpy);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/members/${testMaintainerUserId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ role: "owner" }),
        }
      );

      const res = await updateMemberRolePatch(req, {
        params: Promise.resolve({ orgId: testOrgId, userId: testMaintainerUserId }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.role).toBe("owner");
      expect(data.userId).toBe(testMaintainerUserId);
    });

    it("allows Maintainer to demote a contributor to viewer (200 OK)", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthMaintainerUser,
        session: mockAuthSession,
      });
      activeSpies.push(authSpy);

      let selectCount = 0;
      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount <= 2) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        return {
          from: () => ({
            where: () => ({
              limit: async () => [
                { id: "mem_contrib", role: "contributor", userId: testContributorUserId },
              ],
            }),
          }),
        } as unknown as MockDbChain;
      });
      activeSpies.push(dbSpy);

      const updateSpy = spyOn(dbMock, "update").mockImplementationOnce(() => {
        return {
          set: () => ({
            where: () => ({
              returning: async () => [
                {
                  id: "mem_contrib",
                  orgId: testOrgId,
                  userId: testContributorUserId,
                  role: "viewer",
                  updatedAt: new Date(),
                },
              ],
            }),
          }),
        } as unknown as MockDbChain;
      });
      activeSpies.push(updateSpy);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/members/${testContributorUserId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ role: "viewer" }),
        }
      );

      const res = await updateMemberRolePatch(req, {
        params: Promise.resolve({ orgId: testOrgId, userId: testContributorUserId }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.role).toBe("viewer");
    });
  });

  describe("DELETE /api/orgs/[orgId]/members/[userId] — Remove Member", () => {
    it("returns 401 Unauthorized if caller is unauthenticated", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
      activeSpies.push(authSpy);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/members/${testContributorUserId}`,
        { method: "DELETE" }
      );

      const res = await removeMemberDelete(req, {
        params: Promise.resolve({ orgId: testOrgId, userId: testContributorUserId }),
      });

      expect(res.status).toBe(401);
    });

    it("returns 403 Forbidden if caller is a viewer or contributor", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { ...mockAuthOwnerUser, id: testViewerUserId },
        session: mockAuthSession,
      });
      activeSpies.push(authSpy);

      const dbSpy = spyOn(dbMock, "select").mockImplementationOnce(() => {
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "viewer" }],
            }),
          }),
        } as unknown as MockDbChain;
      });
      activeSpies.push(dbSpy);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/members/${testContributorUserId}`,
        { method: "DELETE" }
      );

      const res = await removeMemberDelete(req, {
        params: Promise.resolve({ orgId: testOrgId, userId: testContributorUserId }),
      });

      expect(res.status).toBe(403);
    });

    it("returns 403 Forbidden when maintainer attempts to remove an owner", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthMaintainerUser,
        session: mockAuthSession,
      });
      activeSpies.push(authSpy);

      let selectCount = 0;
      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount <= 2) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ id: "mem_owner", role: "owner", userId: testOwnerUserId }],
            }),
          }),
        } as unknown as MockDbChain;
      });
      activeSpies.push(dbSpy);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/members/${testOwnerUserId}`,
        { method: "DELETE" }
      );

      const res = await removeMemberDelete(req, {
        params: Promise.resolve({ orgId: testOrgId, userId: testOwnerUserId }),
      });

      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error).toContain("Maintainers cannot remove organization owners");
    });

    it("The Last Owner Rule: returns 400 Bad Request when attempting to remove the last owner", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthOwnerUser,
        session: mockAuthSession,
      });
      activeSpies.push(authSpy);

      let selectCount = 0;
      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount <= 2) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        if (selectCount === 3) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ id: "mem_owner", role: "owner", userId: testOwnerUserId }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        return {
          from: () => ({
            where: () => ({ limit: async () => [{ id: "mem_owner" }] }),
          }),
        } as unknown as MockDbChain;
      });
      activeSpies.push(dbSpy);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/members/${testOwnerUserId}`,
        { method: "DELETE" }
      );

      const res = await removeMemberDelete(req, {
        params: Promise.resolve({ orgId: testOrgId, userId: testOwnerUserId }),
      });

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("Cannot remove the last owner");
    });

    it("allows Owner to remove an owner when 2+ owners exist", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthOwnerUser,
        session: mockAuthSession,
      });
      activeSpies.push(authSpy);

      let selectCount = 0;
      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount <= 2) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        if (selectCount === 3) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [
                  { id: "mem_owner_2", role: "owner", userId: testSecondOwnerUserId },
                ],
              }),
            }),
          } as unknown as MockDbChain;
        }
        return {
          from: () => ({
            where: () => ({ limit: async () => [{ id: "mem_owner_1" }, { id: "mem_owner_2" }] }),
          }),
        } as unknown as MockDbChain;
      });
      activeSpies.push(dbSpy);

      const deleteSpy = spyOn(dbMock, "delete").mockImplementationOnce(() => {
        return {
          where: async () => [{ id: "mem_owner_2" }],
        } as unknown as MockDbChain;
      });
      activeSpies.push(deleteSpy);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/members/${testSecondOwnerUserId}`,
        { method: "DELETE" }
      );

      const res = await removeMemberDelete(req, {
        params: Promise.resolve({ orgId: testOrgId, userId: testSecondOwnerUserId }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.message).toContain("removed successfully");
    });

    it("allows Maintainer to remove a contributor (200 OK)", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthMaintainerUser,
        session: mockAuthSession,
      });
      activeSpies.push(authSpy);

      let selectCount = 0;
      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount <= 2) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        return {
          from: () => ({
            where: () => ({
              limit: async () => [
                { id: "mem_contrib", role: "contributor", userId: testContributorUserId },
              ],
            }),
          }),
        } as unknown as MockDbChain;
      });
      activeSpies.push(dbSpy);

      const deleteSpy = spyOn(dbMock, "delete").mockImplementationOnce(() => {
        return {
          where: async () => [{ id: "mem_contrib" }],
        } as unknown as MockDbChain;
      });
      activeSpies.push(deleteSpy);

      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/members/${testContributorUserId}`,
        { method: "DELETE" }
      );

      const res = await removeMemberDelete(req, {
        params: Promise.resolve({ orgId: testOrgId, userId: testContributorUserId }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
    });
  });
});
