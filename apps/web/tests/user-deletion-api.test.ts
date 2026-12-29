import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { DELETE as deleteUser } from "../src/app/api/user/route";
import { auth } from "../src/lib/auth";
import * as temporalModule from "../src/lib/temporal";
import { db, readDb, users, sessions } from "@/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-0000-0000-0000-000000000001";

const mockAuthUser = {
  id: testUserId,
  email: "delete-me@devorbit.com",
  name: "deleteme",
  avatarUrl: "https://github.com/deleteme.png",
  githubId: "11223344",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_user_delete_test_123",
  userId: testUserId,
  token: "valid_user_delete_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "UserDeletion-Tester/1.0",
};

describe("DELETE /api/user (account soft-delete)", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;
  let readSelectSpy: ReturnType<typeof spyOn>;
  let selectSpy: ReturnType<typeof spyOn>;
  let insertSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    readSelectSpy = spyOn(readDb, "select").mockImplementation((() => ({
      from: () => ({ where: async () => [] }),
    })) as unknown as typeof readDb.select);
    selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({ innerJoin: () => ({ where: async () => [] }) }),
    })) as unknown as typeof db.select);
    insertSpy = spyOn(
      db as unknown as { insert: (...args: any[]) => any },
      "insert"
    ).mockImplementation((() => ({
      values: () => ({
        returning: async () => [{ id: "mock_audit_id" }],
      }),
    })) as any);
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
    insertSpy.mockRestore();
    selectSpy.mockRestore();
    readSelectSpy.mockRestore();
  });

  it("returns 401 Unauthorized when session is missing", async () => {
    getSessionSpy.mockResolvedValueOnce(null);

    const req = new NextRequest("http://localhost:3000/api/user", { method: "DELETE" });
    const res = await deleteUser(req, {});

    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error).toContain("Unauthorized");
  });

  it("sets deletedAt, removes sessions, returns success message", async () => {
    let capturedSet: Record<string, unknown> | null = null;
    let deletedTable: unknown = null;

    const updateSpy = spyOn(db, "update").mockImplementation((() => ({
      set: (values: Record<string, unknown>) => {
        capturedSet = values;
        return {
          where: () => ({
            returning: async () => [{ id: testUserId }],
          }),
        };
      },
    })) as any);

    const deleteSpy = spyOn(db, "delete").mockImplementation(((table: unknown) => {
      deletedTable = table;
      return { where: () => Promise.resolve() };
    }) as any);

    let purgeOptions: any = null;
    const purgeSpy = spyOn(temporalModule, "startUserPurgeWorkflow").mockImplementation(
      async (options) => {
        purgeOptions = options;
        return { workflowId: `user-purge-${testUserId}-mock123` } as any;
      }
    );

    try {
      const req = new NextRequest("http://localhost:3000/api/user", { method: "DELETE" });
      const res = await deleteUser(req, {});

      expect(res.status).toBe(202);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.message).toContain(
        "Account scheduled for deletion; recoverable by an administrator within 30 days."
      );
      expect(data.purgeEnqueued).toBe(true);
      expect(data.workflowId).toBe(`user-purge-${testUserId}-mock123`);

      expect(capturedSet).not.toBeNull();
      expect((capturedSet as unknown as Record<string, unknown>).deletedAt).toBeInstanceOf(Date);
      expect(deletedTable).toBe(sessions);
      expect(updateSpy).toHaveBeenCalledWith(users);
      expect(purgeOptions).not.toBeNull();
      expect(purgeOptions.userId).toBe(testUserId);
    } finally {
      updateSpy.mockRestore();
      deleteSpy.mockRestore();
      purgeSpy.mockRestore();
    }
  });

  it("returns 404 on second DELETE when user already soft-deleted", async () => {
    const updateSpy = spyOn(db, "update").mockImplementation((() => ({
      set: () => ({
        where: () => ({
          returning: async () => [],
        }),
      }),
    })) as any as any);

    const deleteSpy = spyOn(db, "delete").mockImplementation((() => ({
      where: () => Promise.resolve(),
    })) as any);

    try {
      const req = new NextRequest("http://localhost:3000/api/user", { method: "DELETE" });
      const res = await deleteUser(req, {});

      expect(res.status).toBe(404);
      const data = await res.json();
      expect(data.error).toBeDefined();
    } finally {
      updateSpy.mockRestore();
      deleteSpy.mockRestore();
    }
  });
});
