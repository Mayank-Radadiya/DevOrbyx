import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { NextRequest } from "next/server";
import { db, orgMemberships, runs, type OrgRole } from "@/db";
import { approveRunAction } from "@/app/approve/[token]/actions";
import { rejectRunAction } from "@/app/reject/[token]/actions";
import { POST as dispatchApproval } from "@/app/api/internal/email/approval/route";
import {
  consumeMagicLinkToken,
  generateMagicLinkToken,
  resetMagicLinkStoreForTesting,
  type MagicLinkAction,
} from "@/lib/auth/magic-links";
import * as internalAuth from "@/lib/internal-auth";
import { setCacheRedisClientForTesting } from "@/lib/redis-cache";

const runId = "11111111-1111-4111-8111-111111111111";
const orgId = "22222222-2222-4222-8222-222222222222";
const userId = "33333333-3333-4333-8333-333333333333";
const repoId = "44444444-4444-4444-8444-444444444444";
const actionRows = [
  ["approve", approveRunAction],
  ["reject", rejectRunAction],
] as const;

const signal = mock(async () => {});
mock.module("@/lib/temporal", () => ({ signalRunWorkflow: signal }));
mock.module("@/lib/audit-logger", () => ({ logAuditAction: mock(async () => {}) }));

let role: OrgRole | null;
let recipients: Array<{ id: string; email: string; githubUsername: string; role: OrgRole }>;
let databaseError: string | undefined;
const env = {
  NODE_ENV: process.env.NODE_ENV,
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  MAGIC_LINK_SECRET: process.env.MAGIC_LINK_SECRET,
  INTERNAL_API_SECRET: process.env.INTERNAL_API_SECRET,
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
};

function token(action: MagicLinkAction) {
  return generateMagicLinkToken({ action, runId, orgId, userId });
}

function dispatchRequest(secret: string) {
  return new NextRequest("http://localhost/api/internal/email/approval", {
    method: "POST",
    headers: { "content-type": "application/json", "x-internal-secret": secret },
    body: JSON.stringify({ orgId, runId }),
  });
}

beforeEach(() => {
  role = "maintainer";
  recipients = [];
  databaseError = undefined;
  signal.mockClear();
  resetMagicLinkStoreForTesting();
  process.env.MAGIC_LINK_SECRET = crypto.randomUUID();
  process.env.INTERNAL_API_SECRET = crypto.randomUUID();

  spyOn(db, "select").mockImplementation((() => ({
    from: (table: unknown) => {
      const where = () => ({
        limit: async () => {
          if (table === orgMemberships) return role ? [{ orgId, role }] : [];
          if (databaseError) throw new Error(databaseError);
          if (table === runs) {
            return [
              {
                id: runId,
                repoId,
                repoName: "private/fixture-repo",
                plan: { summary: "Private plan" },
                status: "awaiting_approval",
              },
            ];
          }
          return [];
        },
        then: (resolve: (rows: unknown[]) => void) =>
          resolve(table === orgMemberships ? recipients : []),
      });
      return { where, innerJoin: () => ({ where }) };
    },
  })) as unknown as typeof db.select);
  spyOn(db, "update").mockImplementation((() => ({
    set: () => ({ where: async () => [] }),
  })) as unknown as typeof db.update);
});

afterEach(() => {
  mock.restore();
  setCacheRedisClientForTesting(null);
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("Email run decisions", () => {
  for (const [action, handler] of actionRows) {
    test(`${action} rejects an invalid token without returning private fields`, async () => {
      const result = await handler("invalid-token");
      expect(result).toEqual({ status: "expired", message: expect.any(String) });
      expect(db.select).not.toHaveBeenCalled();
      expect(signal).not.toHaveBeenCalled();
    });

    test(`${action} refuses a signed link after the recipient loses membership`, async () => {
      const credential = await token(action);
      role = null;
      const result = await handler(credential);
      expect(result).toEqual({ status: "expired", message: expect.any(String) });
      expect(signal).not.toHaveBeenCalled();
    });

    test(`${action} refuses a signed link after the recipient is demoted`, async () => {
      const credential = await token(action);
      role = "contributor";
      const result = await handler(credential);
      expect(result).toEqual({ status: "expired", message: expect.any(String) });
      expect(signal).not.toHaveBeenCalled();
    });

    test(`${action} still works for a current maintainer without a session`, async () => {
      const result = await handler(await token(action));
      expect(result.status).toBe("success");
      expect(signal).toHaveBeenCalledTimes(1);
    });

    test(`${action} does not disclose private details from backend errors`, async () => {
      databaseError = "Database contains private/fixture-repo";
      const result = await handler(await token(action));
      expect(result.status).toBe("error");
      expect(result.message).not.toContain(databaseError);
    });
  }

  test("signing requires a configured secret", async () => {
    delete process.env.MAGIC_LINK_SECRET;
    delete process.env.INTERNAL_API_SECRET;
    delete process.env.BETTER_AUTH_SECRET;
    await expect(token("approve")).rejects.toThrow("Magic link signing secret is not configured");
  });

  test.each(["INTERNAL_API_SECRET", "BETTER_AUTH_SECRET"] as const)(
    "signing requires MAGIC_LINK_SECRET even when %s is configured",
    async (otherSecret) => {
      process.env.MAGIC_LINK_SECRET = "   ";
      process.env[otherSecret] = crypto.randomUUID();
      await expect(token("approve")).rejects.toThrow("Magic link signing secret is not configured");
    }
  );

  test("a signed email link is accepted only once on concurrent redemption", async () => {
    const reads = Promise.withResolvers<void>();
    let readCount = 0;
    let stored = false;
    setCacheRedisClientForTesting({
      get: async (key) => {
        // Synchronize only replay checks. Membership caching uses other keys.
        if (!key.startsWith("magic_link:used:")) return null;
        const value = stored ? "1" : null;
        if (++readCount === 2) reads.resolve();
        await reads.promise;
        return value;
      },
      set: async (key, _value, _mode, _ttl, condition?: "NX") => {
        if (!key.startsWith("magic_link:used:")) return "OK";
        if (condition === "NX" && stored) return null;
        stored = true;
        return "OK";
      },
      del: async () => 0,
      scan: async () => ["0", []],
    });
    const credential = await token("approve");
    const results = await Promise.allSettled([
      consumeMagicLinkToken(credential),
      consumeMagicLinkToken(credential),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  test.each(["missing", "blank"])(
    "the internal issuer returns 502 with a %s production key",
    async (key) => {
      Object.assign(process.env, { NODE_ENV: "production" });
      delete process.env.RESEND_API_KEY;
      if (key === "blank") process.env.RESEND_API_KEY = "  ";
      recipients = [
        {
          id: userId,
          email: "recipient@example.com",
          githubUsername: "fixture",
          role: "maintainer",
        },
      ];
      const fetchSpy = spyOn(globalThis, "fetch").mockRejectedValue(
        new Error("Unexpected HTTP request")
      );

      const response = await dispatchApproval(dispatchRequest(process.env.INTERNAL_API_SECRET!));

      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ error: "Failed to dispatch approval emails" });
      expect(fetchSpy).not.toHaveBeenCalled();
    }
  );

  test("the internal issuer reports partial delivery without exposing provider details", async () => {
    Object.assign(process.env, { NODE_ENV: "production", RESEND_API_KEY: "fixture-key" });
    recipients = [
      { id: userId, email: "delivered@example.com", githubUsername: "owner", role: "owner" },
      { id: repoId, email: "failed@example.com", githubUsername: "maintainer", role: "maintainer" },
    ];
    spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("Unexpected HTTP request"))
      .mockResolvedValueOnce(Response.json({ id: "provider-id" }))
      .mockResolvedValueOnce(
        Response.json({ message: "Sensitive provider diagnostic" }, { status: 503 })
      );

    const response = await dispatchApproval(dispatchRequest(process.env.INTERNAL_API_SECRET!));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      status: "partial",
      recipientCount: 1,
      recipients: ["delivered@example.com"],
    });
  });

  test("the internal issuer keeps unexpected failure details out of the response", async () => {
    databaseError = "Sensitive backend diagnostic";
    const response = await dispatchApproval(dispatchRequest(process.env.INTERNAL_API_SECRET!));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Failed to dispatch approval emails" });
  });

  test("the internal issuer refuses a bad secret", async () => {
    expect((await dispatchApproval(dispatchRequest(crypto.randomUUID()))).status).toBe(401);
    expect(db.select).not.toHaveBeenCalled();
  });

  test("the internal issuer requires explicit authentication configuration", async () => {
    delete process.env.INTERNAL_API_SECRET;
    // Isolate the issuer's configuration gate from the shared verifier's legacy fallback.
    spyOn(internalAuth, "verifyInternalApiSecret").mockReturnValue(true);
    expect((await dispatchApproval(dispatchRequest("fixture-credential"))).status).toBe(401);
    expect(db.select).not.toHaveBeenCalled();
  });
});
