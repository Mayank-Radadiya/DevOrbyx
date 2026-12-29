import { describe, expect, it, beforeEach, afterEach, spyOn } from "bun:test";
import { NextRequest } from "next/server";
import {
  PATCH as updateMemberRolePatch,
  DELETE as removeMemberDelete,
} from "../src/app/api/orgs/[orgId]/members/[userId]/route";
import { POST as acceptInvitePost } from "../src/app/api/invites/[token]/accept/route";
import { auth } from "../src/lib/auth";
import { db, orgs } from "../src/db";
import { setCacheRedisClientForTesting, type CacheRedisClient } from "../src/lib/redis-cache";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const ORG_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const OWNER_ID = "11111111-1111-1111-1111-111111111111";
const TARGET_ID = "33333333-3333-3333-3333-333333333333";

const mockSession = {
  id: "sess_test_123",
  userId: OWNER_ID,
  token: "valid_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Bun-Test/1.0",
};

function makeFakeRedis(): CacheRedisClient & {
  store: Map<string, string>;
  deletedKeys: string[];
} {
  const store = new Map<string, string>();
  const deletedKeys: string[] = [];
  return {
    store,
    deletedKeys,
    async get(key) {
      return store.get(key) ?? null;
    },
    async set(key, value) {
      store.set(key, value);
      return "OK";
    },
    async del(...keys) {
      for (const key of keys) {
        deletedKeys.push(key);
        store.delete(key);
      }
      return keys.length;
    },
    async scan(cursor, ...args) {
      const matchIdx = args.indexOf("MATCH");
      const pattern = matchIdx >= 0 ? String(args[matchIdx + 1]) : "*";
      const regex = new RegExp(`^${pattern.replace(/\*/g, ".*")}$`);
      return ["0", [...store.keys()].filter((k) => regex.test(k))] as [string, string[]];
    },
  };
}

describe("Task 106: membership cache invalidation hooks", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];
  let fakeRedis: ReturnType<typeof makeFakeRedis>;

  const ownerUser = {
    id: OWNER_ID,
    email: "owner@devorbit.com",
    name: "octo-owner",
    githubId: "1111",
    githubUsername: "octo-owner",
    avatarUrl: null,
    emailVerified: true,
    isSuperAdmin: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  /** Caller resolves as owner; target membership lookup returns a contributor row. */
  function mockSelectForTargetFlow() {
    let selectCount = 0;
    const spy = spyOn(db, "select").mockImplementation(() => {
      selectCount++;
      if (selectCount <= 2) {
        // Initial and locked RBAC checks → caller is owner
        return routed([{ orgId: ORG_ID, role: "owner" }]) as never;
      }
      // Target membership lookup
      return routed([{ id: "mem_1", role: "contributor", userId: TARGET_ID }]) as never;
    });
    activeSpies.push(
      spy,
      spyOn(db, "transaction").mockImplementation((async (run: (tx: unknown) => Promise<unknown>) =>
        run({
          select: (fields: { id?: unknown }) => {
            if (fields?.id === orgs.id) {
              return { from: () => ({ where: () => ({ for: async () => [{ id: ORG_ID }] }) }) };
            }
            return db.select();
          },
          update: (table: Parameters<typeof db.update>[0]) => db.update(table),
          delete: (table: Parameters<typeof db.delete>[0]) => db.delete(table),
        })) as never)
    );
  }

  function routed(rows: unknown[]): Record<string, unknown> {
    const c: Record<string, unknown> = {};
    c.from = () => {
      c.where = () => c;
      c.limit = () => Promise.resolve(rows);
      return c;
    };
    // Fallback when where() is awaited directly
    c.then = (resolve?: (value: unknown[]) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(rows).then(resolve, reject);
    c.catch = (reject?: (reason: unknown) => unknown) => Promise.resolve(rows).catch(reject);
    return c;
  }

  beforeEach(() => {
    fakeRedis = makeFakeRedis();
    setCacheRedisClientForTesting(fakeRedis);
    spyOn(authApi, "getSession").mockResolvedValue({
      user: ownerUser,
      session: mockSession,
    });
    activeSpies.push(authApi.getSession as unknown as { mockRestore: () => void });
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
    setCacheRedisClientForTesting(null);
  });

  it("PATCH role change deletes user:{targetId}:memberships before responding", async () => {
    mockSelectForTargetFlow();
    const insertSpy = spyOn(db, "insert").mockImplementation(
      () => ({ values: () => ({ returning: async () => [{ id: "audit_1" }] }) }) as never
    );
    activeSpies.push(insertSpy);
    const updateSpy = spyOn(db, "update").mockImplementation(
      () =>
        ({
          set: () => ({
            where: () => ({
              returning: async () => [
                {
                  id: "mem_1",
                  orgId: ORG_ID,
                  userId: TARGET_ID,
                  role: "maintainer",
                  updatedAt: new Date(),
                },
              ],
            }),
          }),
        }) as never
    );
    activeSpies.push(updateSpy);

    const req = new NextRequest(`http://localhost:3000/api/orgs/${ORG_ID}/members/${TARGET_ID}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role: "maintainer" }),
    });
    const res = await updateMemberRolePatch(req, {
      params: Promise.resolve({ orgId: ORG_ID, userId: TARGET_ID }),
    });

    expect(res.status).toBe(200);
    expect(fakeRedis.deletedKeys).toContain(`user:${TARGET_ID}:memberships`);
  });

  it("DELETE member removal deletes user:{targetId}:memberships before responding", async () => {
    mockSelectForTargetFlow();
    const insertSpy = spyOn(db, "insert").mockImplementation(
      () => ({ values: () => ({ returning: async () => [{ id: "audit_1" }] }) }) as never
    );
    activeSpies.push(insertSpy);
    const deleteSpy = spyOn(db, "delete").mockImplementation(
      () => ({ where: () => Promise.resolve([{ id: "mem_1" }]) }) as never
    );
    activeSpies.push(deleteSpy);

    const req = new NextRequest(`http://localhost:3000/api/orgs/${ORG_ID}/members/${TARGET_ID}`, {
      method: "DELETE",
    });
    const res = await removeMemberDelete(req, {
      params: Promise.resolve({ orgId: ORG_ID, userId: TARGET_ID }),
    });

    expect(res.status).toBe(200);
    expect(fakeRedis.deletedKeys).toContain(`user:${TARGET_ID}:memberships`);
  });

  it("accepting an invite deletes the joining user's memberships key", async () => {
    const token = "unit-invite-token";
    const email = "t@devorbit.com";
    activeSpies.push(
      spyOn(authApi, "getSession").mockResolvedValue({
        user: { ...ownerUser, id: TARGET_ID, email },
        session: { ...mockSession, userId: TARGET_ID },
      }),
      spyOn(db, "insert").mockImplementation(
        () => ({ values: () => ({ returning: async () => [{ id: "audit_1" }] }) }) as never
      ),
      spyOn(db, "transaction").mockImplementation((async (run: (tx: unknown) => Promise<unknown>) =>
        run({
          select: (fields: unknown) => ({
            from: () => ({
              where: () =>
                fields
                  ? { for: async () => [{ id: ORG_ID, slug: "example" }] }
                  : {
                      limit: async () => [
                        { orgId: ORG_ID, email, expiresAt: mockSession.expiresAt },
                      ],
                    },
            }),
          }),
          delete: () => ({ where: () => ({ returning: async () => [{ role: "viewer" }] }) }),
          insert: () => ({ values: () => ({ onConflictDoNothing: async () => [] }) }),
        })) as never)
    );
    const req = new NextRequest(`http://localhost:3000/api/invites/${token}/accept`, {
      method: "POST",
    });
    const res = await acceptInvitePost(req, { params: { token } });

    expect(res.status).toBe(200);
    expect(fakeRedis.deletedKeys).toContain(`user:${TARGET_ID}:memberships`);
  });

  it("invalidation failure surfaces as an error instead of silently succeeding", async () => {
    mockSelectForTargetFlow();
    const insertSpy = spyOn(db, "insert").mockImplementation(
      () => ({ values: () => ({ returning: async () => [{ id: "audit_1" }] }) }) as never
    );
    activeSpies.push(insertSpy);
    const updateSpy = spyOn(db, "update").mockImplementation(
      () =>
        ({
          set: () => ({
            where: () => ({
              returning: async () => [
                {
                  id: "mem_1",
                  orgId: ORG_ID,
                  userId: TARGET_ID,
                  role: "maintainer",
                  updatedAt: new Date(),
                },
              ],
            }),
          }),
        }) as never
    );
    activeSpies.push(updateSpy);

    // Simulate Redis accepting writes but failing deletions
    const failingRedis = makeFakeRedis();
    failingRedis.del = async () => {
      throw new Error("READONLY You can't write against a read only replica");
    };
    setCacheRedisClientForTesting(failingRedis);

    const req = new NextRequest(`http://localhost:3000/api/orgs/${ORG_ID}/members/${TARGET_ID}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role: "maintainer" }),
    });
    const res = await updateMemberRolePatch(req, {
      params: Promise.resolve({ orgId: ORG_ID, userId: TARGET_ID }),
    });

    expect(res.status).toBe(500);
  });
});
