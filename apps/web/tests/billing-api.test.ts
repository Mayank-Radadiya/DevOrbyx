import { describe, expect, it, spyOn, beforeAll } from "bun:test";
import { NextRequest } from "next/server";
import { POST as checkoutPost } from "../src/app/api/orgs/[orgId]/billing/checkout/route";
import { POST as portalPost } from "../src/app/api/orgs/[orgId]/billing/portal/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import { getStripeClient } from "../src/lib/stripe";

// Provide a fake key so the lazy singleton can initialize in unit tests
process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "sk_test_billing_api_tests";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbChain = {
  from: (table?: unknown) => MockDbChain;
  innerJoin: (table?: unknown, condition?: unknown) => MockDbChain;
  where: (condition?: unknown) => Promise<unknown[]> & MockDbChain;
  limit: (n: number) => Promise<unknown[]>;
};
type MockDbClient = {
  select: (fields?: unknown) => MockDbChain;
};
const dbMock = db as unknown as MockDbClient;

const testUserId = "a1111111-1111-1111-1111-111111111111";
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
  id: "sess_billing_test_123",
  userId: testUserId,
  token: "valid_billing_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Billing-Tester/1.0",
};

let stripeMock: ReturnType<typeof getStripeClient>;

beforeAll(() => {
  stripeMock = getStripeClient();
});

describe("Task 72: Stripe Checkout & Customer Portal APIs (/api/orgs/[orgId]/billing)", () => {
  describe("POST /api/orgs/[orgId]/billing/checkout", () => {
    it("returns 401 Unauthorized if caller is unauthenticated", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce(null);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/billing/checkout`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ price_id: "price_123" }),
          }
        );

        const res = await checkoutPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(401);
      } finally {
        getSessionSpy.mockRestore();
      }
    });

    it("returns 403 Forbidden if caller is not an owner", async () => {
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

      // Handoff Auth Test: the Stripe SDK must never be touched on 403
      const checkoutSpy = spyOn(stripeMock.checkout.sessions, "create").mockResolvedValueOnce({
        url: "https://checkout.stripe.com/c/pay/should-never-happen",
      } as never);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/billing/checkout`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ price_id: "price_123" }),
          }
        );

        const res = await checkoutPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(403);
        expect(checkoutSpy).not.toHaveBeenCalled();
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
        checkoutSpy.mockRestore();
      }
    });

    it("returns 400 Bad Request if price_id is missing", async () => {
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
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/billing/checkout`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({}),
          }
        );

        const res = await checkoutPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toBe("Validation failed");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("The New Customer Checkout Test: uses customer_email and server-derived client_reference_id when org has no Stripe customer", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const selectSpy = spyOn(dbMock, "select")
        .mockImplementationOnce(
          () =>
            ({
              from: () => ({
                where: () => ({
                  limit: async () => [{ orgId: testOrgId, role: "owner" }],
                }),
              }),
            }) as unknown as MockDbChain
        )
        .mockImplementationOnce(
          () =>
            ({
              from: () => ({
                where: () => ({
                  limit: async () => [{ id: testOrgId, slug: "acme-corp", stripeCustomerId: null }],
                }),
              }),
            }) as unknown as MockDbChain
        );

      const createSpy = spyOn(stripeMock.checkout.sessions, "create").mockResolvedValueOnce({
        url: "https://checkout.stripe.com/c/pay/test-session",
      } as never);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/billing/checkout`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ price_id: "price_pro_monthly" }),
          }
        );

        const res = await checkoutPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(200);

        const data = await res.json();
        expect(data.url).toBe("https://checkout.stripe.com/c/pay/test-session");

        expect(createSpy).toHaveBeenCalledTimes(1);
        const params = createSpy.mock.calls[0][0] as Record<string, unknown>;
        expect(params.customer).toBeUndefined();
        expect(params.customer_email).toBe(mockAuthUser.email);
        expect(params.client_reference_id).toBe(testOrgId);
        expect(params.mode).toBe("subscription");
        expect(params.line_items).toEqual([{ price: "price_pro_monthly", quantity: 1 }]);
        expect(params.success_url).toContain("/dashboard/acme-corp/settings/billing?success=true");
        expect(params.cancel_url).toContain("/dashboard/acme-corp/settings/billing?canceled=true");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
        createSpy.mockRestore();
      }
    });

    it("reuses existing Stripe customer when org already has a stripe_customer_id", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const existingCustomerId = "cus_existing_123";
      const selectSpy = spyOn(dbMock, "select")
        .mockImplementationOnce(
          () =>
            ({
              from: () => ({
                where: () => ({
                  limit: async () => [{ orgId: testOrgId, role: "owner" }],
                }),
              }),
            }) as unknown as MockDbChain
        )
        .mockImplementationOnce(
          () =>
            ({
              from: () => ({
                where: () => ({
                  limit: async () => [
                    { id: testOrgId, slug: "acme-corp", stripeCustomerId: existingCustomerId },
                  ],
                }),
              }),
            }) as unknown as MockDbChain
        );

      const createSpy = spyOn(stripeMock.checkout.sessions, "create").mockResolvedValueOnce({
        url: "https://checkout.stripe.com/c/pay/existing-customer",
      } as never);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/billing/checkout`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ price_id: "price_pro_yearly" }),
          }
        );

        const res = await checkoutPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(200);

        const params = createSpy.mock.calls[0][0] as Record<string, unknown>;
        expect(params.customer).toBe(existingCustomerId);
        expect(params.customer_email).toBeUndefined();
        expect(params.client_reference_id).toBe(testOrgId);
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
        createSpy.mockRestore();
      }
    });

    it("returns 400 Bad Request if price_id is not in the known plans allowlist", async () => {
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
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/billing/checkout`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ price_id: "price_discontinued_internal_999" }),
          }
        );

        const res = await checkoutPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toContain("Unknown");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("routes to the Customer Portal instead of Checkout when a subscription is active", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const selectSpy = spyOn(dbMock, "select")
        .mockImplementationOnce(
          () =>
            ({
              from: () => ({
                where: () => ({
                  limit: async () => [{ orgId: testOrgId, role: "owner" }],
                }),
              }),
            }) as unknown as MockDbChain
        )
        .mockImplementationOnce(
          () =>
            ({
              from: () => ({
                where: () => ({
                  limit: async () => [
                    {
                      id: testOrgId,
                      slug: "acme-corp",
                      plan: "pro",
                      stripeCustomerId: "cus_existing_123",
                      stripeSubscriptionId: "sub_existing_123",
                    },
                  ],
                }),
              }),
            }) as unknown as MockDbChain
        );

      const checkoutSpy = spyOn(stripeMock.checkout.sessions, "create").mockResolvedValueOnce({
        url: "https://checkout.stripe.com/c/pay/should-never-happen",
      } as never);
      const portalSpy = spyOn(stripeMock.billingPortal.sessions, "create").mockResolvedValueOnce({
        url: "https://billing.stripe.com/p/session/existing-sub",
      } as never);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/billing/checkout`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ price_id: "price_pro_monthly" }),
          }
        );

        const res = await checkoutPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.url).toBe("https://billing.stripe.com/p/session/existing-sub");
        expect(data.portal).toBe(true);

        // No second Checkout session — prevents double-billing
        expect(checkoutSpy).not.toHaveBeenCalled();
        expect(portalSpy).toHaveBeenCalledTimes(1);
        const params = portalSpy.mock.calls[0][0] as Record<string, unknown>;
        expect(params.customer).toBe("cus_existing_123");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
        checkoutSpy.mockRestore();
        portalSpy.mockRestore();
      }
    });

    it("returns 409 desync error when a subscription exists without a customer record", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const selectSpy = spyOn(dbMock, "select")
        .mockImplementationOnce(
          () =>
            ({
              from: () => ({
                where: () => ({
                  limit: async () => [{ orgId: testOrgId, role: "owner" }],
                }),
              }),
            }) as unknown as MockDbChain
        )
        .mockImplementationOnce(
          () =>
            ({
              from: () => ({
                where: () => ({
                  limit: async () => [
                    {
                      id: testOrgId,
                      slug: "acme-corp",
                      plan: "pro",
                      stripeCustomerId: null,
                      stripeSubscriptionId: "sub_orphaned_123",
                    },
                  ],
                }),
              }),
            }) as unknown as MockDbChain
        );

      const checkoutSpy = spyOn(stripeMock.checkout.sessions, "create").mockResolvedValueOnce({
        url: "https://checkout.stripe.com/c/pay/should-never-happen",
      } as never);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/billing/checkout`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ price_id: "price_pro_monthly" }),
          }
        );

        const res = await checkoutPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(409);
        const data = await res.json();
        expect(data.error).toContain("desynced");
        expect(checkoutSpy).not.toHaveBeenCalled();
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
        checkoutSpy.mockRestore();
      }
    });

    it("returns 404 if organization does not exist", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const selectSpy = spyOn(dbMock, "select")
        .mockImplementationOnce(
          () =>
            ({
              from: () => ({
                where: () => ({
                  limit: async () => [{ orgId: testOrgId, role: "owner" }],
                }),
              }),
            }) as unknown as MockDbChain
        )
        .mockImplementationOnce(
          () =>
            ({
              from: () => ({
                where: () => ({
                  limit: async () => [],
                }),
              }),
            }) as unknown as MockDbChain
        );

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/billing/checkout`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ price_id: "price_pro_monthly" }),
          }
        );

        const res = await checkoutPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(404);
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });
  });

  describe("POST /api/orgs/[orgId]/billing/portal", () => {
    it("returns 403 Forbidden if caller is not an owner", async () => {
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
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/billing/portal`, {
          method: "POST",
        });

        const res = await portalPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(403);
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("returns 400 Bad Request if org has no Stripe customer (no billing history)", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const selectSpy = spyOn(dbMock, "select")
        .mockImplementationOnce(
          () =>
            ({
              from: () => ({
                where: () => ({
                  limit: async () => [{ orgId: testOrgId, role: "owner" }],
                }),
              }),
            }) as unknown as MockDbChain
        )
        .mockImplementationOnce(
          () =>
            ({
              from: () => ({
                where: () => ({
                  limit: async () => [{ id: testOrgId, slug: "acme-corp", stripeCustomerId: null }],
                }),
              }),
            }) as unknown as MockDbChain
        );

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/billing/portal`, {
          method: "POST",
        });

        const res = await portalPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toContain("No billing account");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("returns 409 desync error if org is on a paid plan but has no Stripe customer", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const selectSpy = spyOn(dbMock, "select")
        .mockImplementationOnce(
          () =>
            ({
              from: () => ({
                where: () => ({
                  limit: async () => [{ orgId: testOrgId, role: "owner" }],
                }),
              }),
            }) as unknown as MockDbChain
        )
        .mockImplementationOnce(
          () =>
            ({
              from: () => ({
                where: () => ({
                  limit: async () => [
                    { id: testOrgId, slug: "acme-corp", plan: "pro", stripeCustomerId: null },
                  ],
                }),
              }),
            }) as unknown as MockDbChain
        );

      const portalSpy = spyOn(stripeMock.billingPortal.sessions, "create").mockResolvedValueOnce({
        url: "https://billing.stripe.com/p/session/should-never-happen",
      } as never);

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/billing/portal`, {
          method: "POST",
        });

        const res = await portalPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(409);
        const data = await res.json();
        expect(data.error).toContain("desynced");
        expect(portalSpy).not.toHaveBeenCalled();
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
        portalSpy.mockRestore();
      }
    });

    it("returns a valid Stripe Portal URL for an existing customer", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });

      const existingCustomerId = "cus_existing_456";
      const selectSpy = spyOn(dbMock, "select")
        .mockImplementationOnce(
          () =>
            ({
              from: () => ({
                where: () => ({
                  limit: async () => [{ orgId: testOrgId, role: "owner" }],
                }),
              }),
            }) as unknown as MockDbChain
        )
        .mockImplementationOnce(
          () =>
            ({
              from: () => ({
                where: () => ({
                  limit: async () => [
                    { id: testOrgId, slug: "acme-corp", stripeCustomerId: existingCustomerId },
                  ],
                }),
              }),
            }) as unknown as MockDbChain
        );

      const createSpy = spyOn(stripeMock.billingPortal.sessions, "create").mockResolvedValueOnce({
        url: "https://billing.stripe.com/p/session/test",
      } as never);

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/billing/portal`, {
          method: "POST",
        });

        const res = await portalPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(200);

        const data = await res.json();
        expect(data.url).toBe("https://billing.stripe.com/p/session/test");

        expect(createSpy).toHaveBeenCalledTimes(1);
        const params = createSpy.mock.calls[0][0] as Record<string, unknown>;
        expect(params.customer).toBe(existingCustomerId);
        expect(params.return_url).toContain("/dashboard/acme-corp/settings/billing");
      } finally {
        getSessionSpy.mockRestore();
        selectSpy.mockRestore();
        createSpy.mockRestore();
      }
    });
  });
});
