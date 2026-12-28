import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { auth } from "../src/lib/auth";
import { db } from "@/db";
import { setCacheRedisClientForTesting } from "@/lib/redis-cache";
import * as temporalModule from "../src/lib/temporal";

process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "sk_test_mock_key_for_tests";
import { getStripeClient } from "../src/lib/stripe";
import { DELETE as deleteAccount } from "../src/app/api/user/account/route";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-0000-0000-0000-000000000001";
const orgAId = "b1111111-0000-0000-0000-000000000001";

const mockAuthUser = {
  id: testUserId,
  email: "developer@devorbit.com",
  name: "devuser",
  avatarUrl: "https://github.com/devuser.png",
  githubId: "99887766",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_account_delete_test_123",
  userId: testUserId,
  token: "valid_account_delete_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "AccountDeletion-Tester/1.0",
};

describe("DELETE /api/user/account (GDPR Account Deletion)", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;
  let stripeCustomersListSpy: ReturnType<typeof spyOn>;
  let stripeSubsListSpy: ReturnType<typeof spyOn>;
  let stripeSubsCancelSpy: ReturnType<typeof spyOn>;
  const cancelledSubs: string[] = [];

  beforeEach(() => {
    cancelledSubs.length = 0;
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    setCacheRedisClientForTesting({
      get: async () => null,
      set: async () => undefined,
      del: async () => undefined,
      scan: async () => ["0", []],
    });
    const stripe = getStripeClient();
    stripeCustomersListSpy = spyOn(stripe.customers, "list").mockResolvedValue({
      data: [{ id: "cus_mock_user_123" }],
    } as any);

    stripeSubsListSpy = spyOn(stripe.subscriptions, "list").mockResolvedValue({
      data: [{ id: "sub_mock_active_1" }, { id: "sub_mock_active_2" }],
    } as any);

    stripeSubsCancelSpy = spyOn(stripe.subscriptions, "cancel").mockImplementation(
      async (subId: string) => {
        cancelledSubs.push(subId);
        return { id: subId, status: "canceled" } as any;
      }
    );
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
    stripeCustomersListSpy.mockRestore();
    stripeSubsListSpy.mockRestore();
    stripeSubsCancelSpy.mockRestore();
    setCacheRedisClientForTesting(null);
  });

  it("returns 401 Unauthorized when unauthenticated", async () => {
    getSessionSpy.mockResolvedValueOnce(null);

    const req = new NextRequest("http://localhost:3000/api/user/account", { method: "DELETE" });
    const res = await deleteAccount(req, {});

    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error).toContain("Unauthorized");
  });

  it("The Sole Owner Constraint Test: rejects deletion with 400 Bad Request when user is the sole owner of an org", async () => {
    const selectSpy = spyOn(db, "select").mockImplementation(((fields?: any) => {
      // 1. ownedMemberships query
      if (fields && fields.orgId) {
        return {
          from: () => ({
            innerJoin: () => ({
              where: () =>
                Promise.resolve([
                  {
                    orgId: orgAId,
                    orgName: "Org A (Sole Owner)",
                    orgSlug: "org-a",
                    stripeSubscriptionId: "sub_mock_active_1",
                  },
                ]),
            }),
          }),
        };
      }
      // 2. ownerCount query (count = 1 -> sole owner)
      if (fields && fields.count) {
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => Promise.resolve([{ count: 1 }]),
            }),
          }),
        };
      }
      return {
        from: () => ({
          where: () => Promise.resolve([]),
        }),
      };
    }) as any);

    let deleteCalled = false;
    const deleteSpy = spyOn(db, "delete").mockImplementation((() => {
      deleteCalled = true;
      return { where: () => Promise.resolve() };
    }) as any);

    try {
      const req = new NextRequest("http://localhost:3000/api/user/account", { method: "DELETE" });
      const res = await deleteAccount(req, {});

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.code).toBe("SOLE_OWNER_CONSTRAINT");
      expect(data.error).toContain("sole owner");
      expect(data.error).toContain("Org A (Sole Owner)");
      expect(deleteCalled).toBe(false);
    } finally {
      selectSpy.mockRestore();
      deleteSpy.mockRestore();
    }
  });

  it("allows deletion when the user has co-owners in their organization (ownerCount > 1)", async () => {
    const selectSpy = spyOn(db, "select").mockImplementation(((fields?: any) => {
      if (fields && fields.orgId) {
        return {
          from: () => ({
            innerJoin: () => ({
              where: () =>
                Promise.resolve([
                  {
                    orgId: orgAId,
                    orgName: "Org A (Co-Owned)",
                    orgSlug: "org-a",
                    stripeSubscriptionId: "sub_mock_active_1",
                  },
                ]),
            }),
          }),
        };
      }
      if (fields && fields.count) {
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => Promise.resolve([{ count: 2 }]),
            }),
          }),
        };
      }
      return {
        from: () => ({
          where: () => Promise.resolve([]),
        }),
      };
    }) as any);

    let purgeOptions: any = null;
    const purgeSpy = spyOn(temporalModule, "startUserPurgeWorkflow").mockImplementation(
      async (options) => {
        purgeOptions = options;
        return { workflowId: `user-purge-${testUserId}-mock123` } as any;
      }
    );

    let deleteCalled = false;
    const deleteSpy = spyOn(db, "delete").mockImplementation((() => {
      deleteCalled = true;
      return { where: () => Promise.resolve() };
    }) as any);

    try {
      const req = new NextRequest("http://localhost:3000/api/user/account", { method: "DELETE" });
      const res = await deleteAccount(req, {});

      expect(res.status).toBe(202);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.workflowId).toBe(`user-purge-${testUserId}-mock123`);
      expect(purgeOptions).not.toBeNull();
      expect(purgeOptions.userId).toBe(testUserId);
      // Direct row delete is gone — the purge workflow owns deletion.
      expect(deleteCalled).toBe(false);

      expect(cancelledSubs).toEqual(["sub_mock_active_1"]);

      // Verify cookies are wiped
      const cookieHeader = res.headers.get("set-cookie") || "";
      expect(cookieHeader).toContain("better-auth.session_token=");
      expect(cookieHeader).toContain("Max-Age=0");
    } finally {
      selectSpy.mockRestore();
      purgeSpy.mockRestore();
      deleteSpy.mockRestore();
    }
  });

  it("allows deletion when the user owns no organizations (e.g. member/viewer only)", async () => {
    const selectSpy = spyOn(db, "select").mockImplementation(((fields?: any) => {
      if (fields && fields.orgId) {
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => Promise.resolve([]),
            }),
          }),
        };
      }
      return {
        from: () => ({
          where: () => Promise.resolve([]),
        }),
      };
    }) as any);

    let deleteCalled = false;
    const deleteSpy = spyOn(db, "delete").mockImplementation((() => {
      deleteCalled = true;
      return { where: () => Promise.resolve() };
    }) as any);

    const purgeSpy = spyOn(temporalModule, "startUserPurgeWorkflow").mockImplementation(
      async () => ({ workflowId: `user-purge-${testUserId}-mock123` }) as any
    );

    try {
      const req = new NextRequest("http://localhost:3000/api/user/account", { method: "DELETE" });
      const res = await deleteAccount(req, {});

      expect(res.status).toBe(202);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(deleteCalled).toBe(false);
    } finally {
      selectSpy.mockRestore();
      deleteSpy.mockRestore();
      purgeSpy.mockRestore();
    }
  });
});
