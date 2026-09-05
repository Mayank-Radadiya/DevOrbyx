import { describe, expect, it, spyOn, beforeEach, afterEach, mock } from "bun:test";
import { NextRequest } from "next/server";
import { auth } from "../src/lib/auth";
import * as temporalModule from "../src/lib/temporal";
import { db, orgs } from "@/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-0000-0000-0000-000000000001";
const testOrgId = "b1111111-0000-0000-0000-000000000001";

const mockAuthUser = {
  id: testUserId,
  email: "org-owner@devorbit.com",
  name: "orgowner",
  avatarUrl: "https://github.com/orgowner.png",
  githubId: "55667788",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_org_delete_test_123",
  userId: testUserId,
  token: "valid_org_delete_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "OrgDeletion-Tester/1.0",
};

const stripeState = {
  cancelCalls: [] as string[],
  cancelError: null as Error | null,
};

// Mock @/lib/stripe BEFORE importing the route module
mock.module("@/lib/stripe", () => ({
  getStripeClient: () => ({
    subscriptions: {
      cancel: async (subscriptionId: string) => {
        if (stripeState.cancelError) {
          throw stripeState.cancelError;
        }
        stripeState.cancelCalls.push(subscriptionId);
        return { id: subscriptionId, status: "canceled" };
      },
    },
  }),
}));

const { DELETE: deleteOrg } = await import("../src/app/api/orgs/[orgId]/route");

function createSelectMock(userRole: string | null, orgRow?: Record<string, unknown> | null) {
  return spyOn(db, "select").mockImplementation(((fields?: any) => {
    if (fields && fields.role) {
      return {
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve(userRole ? [{ orgId: testOrgId, role: userRole }] : []),
          }),
        }),
      };
    }
    if (fields && fields.stripeSubscriptionId !== undefined) {
      return {
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve(orgRow ? [orgRow] : []),
          }),
        }),
      };
    }
    return {
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve([]),
        }),
      }),
    };
  }) as any);
}

describe("DELETE /api/orgs/[orgId] (org soft-delete)", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;
  let insertSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    stripeState.cancelCalls = [];
    stripeState.cancelError = null;
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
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
  });

  it("returns 403 Forbidden for non-owner members", async () => {
    const selectSpy = createSelectMock("maintainer");

    try {
      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}`, {
        method: "DELETE",
      });
      const res = await deleteOrg(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error).toContain("Forbidden");
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("soft-deletes org for owner, enqueues purge workflow (202), and awaits subscriptions.cancel when subscription present", async () => {
    const selectSpy = createSelectMock("owner", {
      stripeSubscriptionId: "sub_test_123",
      stripeCustomerId: "cus_test_123",
      deletedAt: null,
    });

    let capturedSet: Record<string, unknown> | null = null;
    const updateSpy = spyOn(db, "update").mockImplementation((() => ({
      set: (values: Record<string, unknown>) => {
        capturedSet = values;
        return { where: () => Promise.resolve() };
      },
    })) as any as any);

    let purgeOptions: any = null;
    const purgeSpy = spyOn(temporalModule, "startOrgPurgeWorkflow").mockImplementation(
      async (options) => {
        purgeOptions = options;
        return { workflowId: `org-purge-${testOrgId}-mock123` } as any;
      }
    );

    try {
      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}`, {
        method: "DELETE",
      });
      const res = await deleteOrg(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(202);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.graceDays).toBe(30);
      expect(data.purgeEnqueued).toBe(true);
      expect(data.workflowId).toBe(`org-purge-${testOrgId}-mock123`);

      expect(stripeState.cancelCalls).toEqual(["sub_test_123"]);

      expect(capturedSet).not.toBeNull();
      expect(capturedSet!.deletedAt).toBeInstanceOf(Date);
      expect(capturedSet!.plan).toBe("free");
      expect(capturedSet!.stripeSubscriptionId).toBeNull();
      expect(updateSpy).toHaveBeenCalledWith(orgs);
      expect(purgeOptions).not.toBeNull();
      expect(purgeOptions.orgId).toBe(testOrgId);
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
      purgeSpy.mockRestore();
    }
  });

  it("returns 502 and does not soft-delete when Stripe cancel fails", async () => {
    const selectSpy = createSelectMock("owner", {
      stripeSubscriptionId: "sub_test_fail",
      stripeCustomerId: "cus_test_fail",
      deletedAt: null,
    });

    stripeState.cancelError = new Error("Stripe is down");

    const updateSpy = spyOn(db, "update").mockImplementation((() => ({
      set: () => ({ where: () => Promise.resolve() }),
    })) as any);

    try {
      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}`, {
        method: "DELETE",
      });
      const res = await deleteOrg(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(502);
      const data = await res.json();
      expect(data.error).toContain("Failed to cancel Stripe subscription");
      expect(updateSpy).not.toHaveBeenCalled();
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
    }
  });

  it("returns 202 with purgeEnqueued:false when Temporal enqueue fails (sweep backstop covers)", async () => {
    const selectSpy = createSelectMock("owner", {
      stripeSubscriptionId: null,
      stripeCustomerId: "cus_test_nosub",
      deletedAt: null,
    });

    const updateSpy = spyOn(db, "update").mockImplementation((() => ({
      set: () => ({ where: () => Promise.resolve() }),
    })) as any);

    const purgeSpy = spyOn(temporalModule, "startOrgPurgeWorkflow").mockRejectedValueOnce(
      new Error("Temporal down")
    );

    try {
      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}`, {
        method: "DELETE",
      });
      const res = await deleteOrg(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(202);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.purgeEnqueued).toBe(false);
      expect(data.workflowId).toBeNull();
      expect(updateSpy).toHaveBeenCalled();
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
      purgeSpy.mockRestore();
    }
  });
});
