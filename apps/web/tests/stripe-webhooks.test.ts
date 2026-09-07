import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { POST as stripePost } from "../src/app/api/webhooks/stripe/route";
import { db } from "../src/db";
import { getStripeClient } from "../src/lib/stripe";
import {
  recordWebhookDelivery,
  setWebhookDedupRedisClientForTesting,
  type WebhookDedupRedisClient,
} from "../src/lib/webhook-dedup";

// Provide fake keys so the lazy Stripe singleton can initialize in unit tests
process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "sk_test_stripe_webhook_tests";
process.env.STRIPE_WEBHOOK_SECRET =
  process.env.STRIPE_WEBHOOK_SECRET || "whsec_stripe_webhook_tests";

const WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET;
const stripe = getStripeClient();
const testOrgId = "c1111111-1111-1111-1111-111111111111";

type MockSelectChain = {
  from: (table?: unknown) => {
    innerJoin?: (
      table?: unknown,
      condition?: unknown
    ) => {
      where: (condition?: unknown) => {
        limit: (n: number) => Promise<unknown[]>;
      };
    };
    where: (condition?: unknown) => {
      limit: (n: number) => Promise<unknown[]>;
    };
  };
};
type MockUpdateChain = {
  set: (values: Record<string, unknown>) => {
    where: (condition?: unknown) => Promise<unknown[]>;
  };
};
type MockInsertChain = {
  values: (vals?: unknown) => {
    returning: (fields?: unknown) => Promise<unknown[]>;
  };
};
type MockDbClient = {
  select: (fields?: unknown) => MockSelectChain;
  update: (table?: unknown) => MockUpdateChain;
  insert: (table?: unknown) => MockInsertChain;
};
const dbMock = db as unknown as MockDbClient;
spyOn(dbMock, "insert").mockImplementation(() => ({
  values: () => ({
    returning: async () => [{ id: "audit_mock_id" }],
  }),
}));

function makeEvent(type: string, dataObject: Record<string, unknown>) {
  return {
    id: `evt_test_${Math.random().toString(36).slice(2)}`,
    object: "event",
    api_version: "2026-07-29.dahlia",
    created: Math.floor(Date.now() / 1000),
    data: { object: dataObject },
    livemode: false,
    pending_webhooks: 1,
    request: { id: null, idempotency_key: null },
    type,
  };
}

async function buildSignedRequest(event: Record<string, unknown>): Promise<NextRequest> {
  const payload = JSON.stringify(event);
  const signature = await stripe.webhooks.generateTestHeaderStringAsync({
    payload,
    secret: WEBHOOK_SECRET,
  });
  return new NextRequest("http://localhost:3000/api/webhooks/stripe", {
    method: "POST",
    headers: { "stripe-signature": signature },
    body: payload,
  });
}

const checkoutSessionPayload = {
  id: "cs_test_123",
  object: "checkout.session",
  customer: "cus_test_123",
  subscription: "sub_test_123",
  client_reference_id: testOrgId,
};

describe("Task 73: Stripe Webhook Receiver (/api/webhooks/stripe)", () => {
  it("returns 400 with 'Webhook Error' when the stripe-signature header is missing", async () => {
    const req = new NextRequest("http://localhost:3000/api/webhooks/stripe", {
      method: "POST",
      body: JSON.stringify(makeEvent("checkout.session.completed", checkoutSessionPayload)),
    });

    const res = await stripePost(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain("Webhook Error");
  });

  it("returns 400 with 'Webhook Error' when the signature is invalid", async () => {
    const req = new NextRequest("http://localhost:3000/api/webhooks/stripe", {
      method: "POST",
      headers: { "stripe-signature": "t=1700000000,v1=invalid_signature_value" },
      body: JSON.stringify(makeEvent("checkout.session.completed", checkoutSessionPayload)),
    });

    const res = await stripePost(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain("Webhook Error");
  });

  it("upgrades org to pro and stores Stripe ids on checkout.session.completed via client_reference_id", async () => {
    let capturedSet: Record<string, unknown> | undefined;
    const updateSpy = spyOn(dbMock, "update").mockImplementationOnce(
      () =>
        ({
          set: (values: Record<string, unknown>) => {
            capturedSet = values;
            return { where: async () => [] };
          },
        }) as unknown as MockUpdateChain
    );

    try {
      const req = await buildSignedRequest(
        makeEvent("checkout.session.completed", checkoutSessionPayload)
      );
      const res = await stripePost(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.received).toBe(true);

      expect(updateSpy).toHaveBeenCalledTimes(1);
      expect(capturedSet?.plan).toBe("pro");
      expect(capturedSet?.stripeCustomerId).toBe("cus_test_123");
      expect(capturedSet?.stripeSubscriptionId).toBe("sub_test_123");
    } finally {
      updateSpy.mockRestore();
    }
  });

  it("falls back to lookup by stripe customer id when client_reference_id is absent", async () => {
    let capturedSet: Record<string, unknown> | undefined;
    const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
      () =>
        ({
          from: () => ({
            where: () => ({
              limit: async () => [{ id: testOrgId }],
            }),
          }),
        }) as unknown as MockSelectChain
    );
    const updateSpy = spyOn(dbMock, "update").mockImplementationOnce(
      () =>
        ({
          set: (values: Record<string, unknown>) => {
            capturedSet = values;
            return { where: async () => [] };
          },
        }) as unknown as MockUpdateChain
    );

    try {
      const req = await buildSignedRequest(
        makeEvent("checkout.session.completed", {
          ...checkoutSessionPayload,
          client_reference_id: null,
        })
      );
      const res = await stripePost(req);

      expect(res.status).toBe(200);
      expect(selectSpy).toHaveBeenCalled();
      expect(updateSpy).toHaveBeenCalledTimes(1);
      expect(capturedSet?.plan).toBe("pro");
      expect(capturedSet?.stripeCustomerId).toBe("cus_test_123");
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
    }
  });

  it("skips checkout.session.completed without error when no matching org exists", async () => {
    const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
      () =>
        ({
          from: () => ({
            where: () => ({
              limit: async () => [],
            }),
          }),
        }) as unknown as MockSelectChain
    );

    try {
      const req = await buildSignedRequest(
        makeEvent("checkout.session.completed", {
          ...checkoutSessionPayload,
          client_reference_id: null,
        })
      );
      const res = await stripePost(req);

      expect(res.status).toBe(200);
      expect(selectSpy).toHaveBeenCalled();
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("syncs plan to pro on customer.subscription.updated for an active subscription", async () => {
    let capturedSet: Record<string, unknown> | undefined;
    const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
      () =>
        ({
          from: () => ({
            where: () => ({
              limit: async () => [{ id: testOrgId }],
            }),
          }),
        }) as unknown as MockSelectChain
    );
    const updateSpy = spyOn(dbMock, "update").mockImplementationOnce(
      () =>
        ({
          set: (values: Record<string, unknown>) => {
            capturedSet = values;
            return { where: async () => [] };
          },
        }) as unknown as MockUpdateChain
    );

    try {
      const req = await buildSignedRequest(
        makeEvent("customer.subscription.updated", {
          id: "sub_test_123",
          object: "subscription",
          customer: "cus_test_123",
          status: "active",
        })
      );
      const res = await stripePost(req);

      expect(res.status).toBe(200);
      expect(selectSpy).toHaveBeenCalled();
      expect(updateSpy).toHaveBeenCalledTimes(1);
      expect(capturedSet?.plan).toBe("pro");
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
    }
  });

  it("downgrades org to free and clears subscription id on customer.subscription.deleted", async () => {
    let capturedSet: Record<string, unknown> | undefined;
    const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
      () =>
        ({
          from: () => ({
            where: () => ({
              limit: async () => [{ id: testOrgId }],
            }),
          }),
        }) as unknown as MockSelectChain
    );
    const updateSpy = spyOn(dbMock, "update").mockImplementationOnce(
      () =>
        ({
          set: (values: Record<string, unknown>) => {
            capturedSet = values;
            return { where: async () => [] };
          },
        }) as unknown as MockUpdateChain
    );

    try {
      const req = await buildSignedRequest(
        makeEvent("customer.subscription.deleted", {
          id: "sub_test_123",
          object: "subscription",
          customer: "cus_test_123",
          status: "canceled",
        })
      );
      const res = await stripePost(req);

      expect(res.status).toBe(200);
      expect(selectSpy).toHaveBeenCalled();
      // Task 161: downgrade also clears the LiteLLM virtual key (extra update).
      expect(updateSpy).toHaveBeenCalled();
      expect(capturedSet?.plan).toBe("free");
      expect(capturedSet?.stripeSubscriptionId).toBeNull();
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
    }
  });

  it("acknowledges unhandled event types with 200 without touching the database", async () => {
    const selectSpy = spyOn(dbMock, "select");
    const updateSpy = spyOn(dbMock, "update");

    try {
      const req = await buildSignedRequest(
        makeEvent("invoice.payment_succeeded", { id: "in_test_123", object: "invoice" })
      );
      const res = await stripePost(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.received).toBe(true);
      expect(selectSpy).not.toHaveBeenCalled();
      expect(updateSpy).not.toHaveBeenCalled();
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
    }
  });
});

function makeFakeRedisClient(): WebhookDedupRedisClient & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async set(key: string, value: string, _mode?: string, _ttl?: number, flag?: string) {
      if (flag === "NX" && store.has(key)) return null;
      store.set(key, value);
      return "OK";
    },
    async del(...keys: string[]) {
      for (const k of keys) store.delete(k);
      return keys.length;
    },
    status: "ready",
  };
}

describe("Task 159: Stripe webhook dedup + ordering", () => {
  afterEach(() => {
    setWebhookDedupRedisClientForTesting(null);
  });

  it("invalid signature makes zero database calls", async () => {
    // NOTE: db.insert is module-mocked at file top-level with an
    // accumulated call history, so only select/update are asserted here.
    const selectSpy = spyOn(dbMock, "select");
    const updateSpy = spyOn(dbMock, "update");
    try {
      const req = new NextRequest("http://localhost:3000/api/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": "t=1700000000,v1=invalid_signature_value" },
        body: JSON.stringify(makeEvent("checkout.session.completed", checkoutSessionPayload)),
      });
      const res = await stripePost(req);
      expect(res.status).toBe(400);
      expect(selectSpy).not.toHaveBeenCalled();
      expect(updateSpy).not.toHaveBeenCalled();
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
    }
  });

  it("duplicate Stripe event id returns 200 duplicate without touching the database", async () => {
    const fake = makeFakeRedisClient();
    setWebhookDedupRedisClientForTesting(fake);
    await recordWebhookDelivery("stripe:evt_dup_123");

    const selectSpy = spyOn(dbMock, "select");
    const updateSpy = spyOn(dbMock, "update");
    try {
      const req = await buildSignedRequest({
        ...makeEvent("checkout.session.completed", checkoutSessionPayload),
        id: "evt_dup_123",
      });
      const res = await stripePost(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.received).toBe(true);
      expect(data.status).toBe("duplicate");
      expect(selectSpy).not.toHaveBeenCalled();
      expect(updateSpy).not.toHaveBeenCalled();
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
    }
  });

  it("out-of-order updated-before-checkout converges to pro with both Stripe ids", async () => {
    const fake = makeFakeRedisClient();
    setWebhookDedupRedisClientForTesting(fake);
    // In-memory org row keyed by customer id.
    const orgRow: Record<string, string | null> = {
      id: testOrgId,
      plan: "free",
      stripeCustomerId: "cus_ooo_123",
      stripeSubscriptionId: null,
    };
    const selectSpy = spyOn(dbMock, "select").mockImplementation(
      () =>
        ({
          from: () => ({
            innerJoin: () => ({
              where: () => ({ limit: async () => [] }),
            }),
            where: () => ({ limit: async () => [{ id: testOrgId }] }),
          }),
        }) as unknown as MockSelectChain
    );
    const updateSpy = spyOn(dbMock, "update").mockImplementation(
      () =>
        ({
          set: (values: Record<string, unknown>) => {
            Object.assign(orgRow, values);
            return { where: async () => [] };
          },
        }) as unknown as MockUpdateChain
    );
    try {
      // 1. subscription.updated arrives first.
      const updatedReq = await buildSignedRequest(
        makeEvent("customer.subscription.updated", {
          id: "sub_ooo_123",
          object: "subscription",
          customer: "cus_ooo_123",
          status: "active",
        })
      );
      const updatedRes = await stripePost(updatedReq);
      expect(updatedRes.status).toBe(200);

      // 2. Delayed checkout.session.completed arrives second.
      const checkoutReq = await buildSignedRequest(
        makeEvent("checkout.session.completed", {
          id: "cs_ooo_123",
          object: "checkout.session",
          customer: "cus_ooo_123",
          subscription: "sub_ooo_123",
          client_reference_id: testOrgId,
        })
      );
      const checkoutRes = await stripePost(checkoutReq);
      expect(checkoutRes.status).toBe(200);

      expect(orgRow.plan).toBe("pro");
      expect(orgRow.stripeCustomerId).toBe("cus_ooo_123");
      expect(orgRow.stripeSubscriptionId).toBe("sub_ooo_123");
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
    }
  });

  it("Task 162: automatically dispatches resume_run signal to paused runs on checkout.session.completed", async () => {
    const temporalModule = await import("../src/lib/temporal");
    const signalSpy = spyOn(temporalModule, "signalRunWorkflow").mockResolvedValue(undefined);

    const pausedRunId = "d5555555-5555-5555-5555-555555555555";
    const selectSpy = spyOn(dbMock, "select").mockImplementation(
      () =>
        ({
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [{ id: pausedRunId, temporalWorkflowId: `run-${pausedRunId}` }],
              }),
            }),
            where: () => ({ limit: async () => [{ id: testOrgId }] }),
          }),
        }) as unknown as MockSelectChain
    );
    const updateSpy = spyOn(dbMock, "update").mockImplementation(
      () =>
        ({
          set: () => ({ where: async () => [] }),
        }) as unknown as MockUpdateChain
    );

    try {
      const req = await buildSignedRequest(
        makeEvent("checkout.session.completed", checkoutSessionPayload)
      );
      const res = await stripePost(req);
      expect(res.status).toBe(200);

      expect(signalSpy).toHaveBeenCalledWith(`run-${pausedRunId}`, "resume_run", "stripe-webhook");
    } finally {
      selectSpy.mockRestore();
      updateSpy.mockRestore();
      signalSpy.mockRestore();
    }
  });
});
