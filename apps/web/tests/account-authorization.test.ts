import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { PgDialect } from "drizzle-orm/pg-core";
import { NextRequest } from "next/server";
import { db, personalAccessTokens, users } from "@/db";
import { POST as notify } from "@/app/api/internal/notifications/route";
import * as account from "@/app/api/user/account/route";
import * as preferences from "@/app/api/user/preferences/route";
import * as privacy from "@/app/api/user/privacy/export/route";
import * as profile from "@/app/api/user/profile/route";
import * as user from "@/app/api/user/route";
import * as token from "@/app/api/user/tokens/[tokenId]/route";
import * as tokens from "@/app/api/user/tokens/route";
import * as stats from "@/app/api/users/[userId]/stats/route";
import * as consent from "@/app/api/users/me/consent/route";
import * as testAuth from "@/app/api/test-auth/route";
import * as verify from "@/app/api/v1/auth/verify/route";
import { auth } from "@/lib/auth";
import { hashToken } from "@/lib/pat";
import type { SQL } from "drizzle-orm";

const purge = mock(async () => ({ workflowId: "purge-test" }));
const exportData = mock(async (_input: { userId: string; email: string }) => ({
  workflowId: "export-test",
}));
const findCustomers = mock(async () => ({ data: [{ id: "cus_other_org" }] }));
const listSubscriptions = mock(async () => ({ data: [{ id: "sub_other_org" }] }));
const cancelSubscription = mock(async (_id: string) => ({}));

mock.module("@/lib/temporal", () => ({
  startUserPurgeWorkflow: purge,
  startDataExportWorkflow: exportData,
}));
mock.module("@/lib/stripe", () => ({
  getStripeClient: () => ({
    customers: { list: findCustomers },
    subscriptions: { list: listSubscriptions, cancel: cancelSubscription },
  }),
}));
mock.module("@/lib/redis-cache", () => ({
  getCache: async () => null,
  invalidateCache: async () => undefined,
  setCache: async () => undefined,
}));

const ownerId = "a0000000-0000-0000-0000-000000000001";
const otherUserId = "a0000000-0000-0000-0000-000000000002";
const tokenId = "a0000000-0000-0000-0000-000000000003";
const orgId = "a0000000-0000-0000-0000-000000000004";
const storedToken = "do_pat_local_fixture";
const timestamp = new Date("2026-01-01T00:00:00Z");
const sql = new PgDialect();
const identity = {
  user: {
    id: ownerId,
    email: "member@example.test",
    name: "github-login",
    githubId: "100",
    emailVerified: true,
    createdAt: timestamp,
    updatedAt: timestamp,
  },
  session: {
    id: "session-test",
    token: "session-test",
    userId: ownerId,
    expiresAt: new Date("2099-01-01T00:00:00Z"),
    createdAt: timestamp,
    updatedAt: timestamp,
  },
};

const authApi = auth.api as unknown as { getSession: () => Promise<unknown> };
let currentSession: unknown;
let selection: (table: unknown, fields?: Record<string, unknown>) => unknown[];
let updateValues: Record<string, unknown> | undefined;
let deletePredicate: SQL | undefined;

beforeEach(() => {
  currentSession = null;
  updateValues = undefined;
  deletePredicate = undefined;
  selection = () => {
    throw new Error("Unexpected database read");
  };
  spyOn(authApi, "getSession").mockImplementation(async () => currentSession);
  spyOn(db, "select").mockImplementation(((fields?: Record<string, unknown>) => ({
    from: (table: unknown) => ({
      innerJoin: () => ({ where: async () => selection(table, fields) }),
      where: () => ({
        limit: async () => selection(table, fields),
        orderBy: async () => selection(table, fields),
        then: (resolve: (rows: unknown[]) => void) => resolve(selection(table, fields)),
      }),
    }),
  })) as unknown as typeof db.select);
  spyOn(db, "update").mockImplementation((() => ({
    set: (values: Record<string, unknown>) => {
      updateValues = values;
      return {
        where: () =>
          Object.assign(Promise.resolve(), {
            returning: async () => [{ id: ownerId, githubUsername: "github-login", ...values }],
          }),
      };
    },
  })) as unknown as typeof db.update);
  spyOn(db, "delete").mockImplementation((() => ({
    where: (predicate: SQL) => {
      deletePredicate = predicate;
      return Object.assign(Promise.resolve(), {
        returning: async () =>
          sql.sqlToQuery(predicate).params.includes(ownerId) ? [] : [{ id: tokenId }],
      });
    },
  })) as unknown as typeof db.delete);
  spyOn(db, "insert").mockImplementation((() => {
    throw new Error("Unexpected database insert");
  }) as unknown as typeof db.insert);
  spyOn(db, "execute").mockImplementation((() => {
    throw new Error("Unexpected raw database query");
  }) as unknown as typeof db.execute);
});

afterEach(() => {
  mock.restore();
  purge.mockClear();
  exportData.mockClear();
  cancelSubscription.mockClear();
});

function request(path: string, method = "GET", body?: object, headers?: HeadersInit): NextRequest {
  return new NextRequest(`http://localhost${path}`, {
    method,
    body: body && JSON.stringify(body),
    headers,
  });
}

describe("Account route authorization", () => {
  it.each([
    ["GET", "/api/test-auth", testAuth.GET],
    ["DELETE", "/api/user/account", account.DELETE],
    ["GET", "/api/user/preferences", preferences.GET],
    ["PATCH", "/api/user/preferences", preferences.PATCH],
    ["POST", "/api/user/privacy/export", privacy.POST],
    ["GET", "/api/user/profile", profile.GET],
    ["PATCH", "/api/user/profile", profile.PATCH],
    ["DELETE", "/api/user", user.DELETE],
    ["GET", "/api/user/tokens", tokens.GET],
    ["POST", "/api/user/tokens", tokens.POST],
    ["DELETE", "/api/user/tokens/token", token.DELETE],
    ["GET", "/api/users/me/consent", consent.GET],
    ["POST", "/api/users/me/consent", consent.POST],
    ["GET", "/api/v1/auth/verify", verify.GET],
  ] as const)("%s %s refuses a signed-out request", async (method, path, handler) => {
    expect((await handler(request(path, method))).status).toBe(401);
    expect(db.select).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
    expect(db.delete).not.toHaveBeenCalled();
    expect(db.insert).not.toHaveBeenCalled();
    expect(purge).not.toHaveBeenCalled();
    expect(exportData).not.toHaveBeenCalled();
  });

  it("preserves an organization with a sole owner on the soft-delete path", async () => {
    currentSession = identity;
    selection = (_table, fields) =>
      fields?.count ? [{ count: 1 }] : [{ orgId, orgName: "Team A", stripeSubscriptionId: null }];

    const response = await user.DELETE(request("/api/user", "DELETE"));

    expect(response.status).toBe(400);
    expect(db.update).not.toHaveBeenCalled();
    expect(purge).not.toHaveBeenCalled();
  });

  it("leaves an unrelated Stripe subscription untouched during self-deletion", async () => {
    const previousKey = process.env.STRIPE_SECRET_KEY;
    process.env.STRIPE_SECRET_KEY = "sk_test_account_fixture";
    currentSession = identity;
    selection = () => [];

    try {
      const response = await account.DELETE(request("/api/user/account", "DELETE"));

      expect(response.status).toBe(202);
      expect(cancelSubscription).not.toHaveBeenCalled();
    } finally {
      if (previousKey === undefined) delete process.env.STRIPE_SECRET_KEY;
      else process.env.STRIPE_SECRET_KEY = previousKey;
    }
  });

  it("rejects a PAT after its account is soft-deleted", async () => {
    selection = (table) =>
      table === personalAccessTokens
        ? [{ id: tokenId, userId: ownerId, tokenHash: hashToken(storedToken), expiresAt: null }]
        : [{ ...identity.user, deletedAt: timestamp, githubUsername: "github-login" }];

    const response = await testAuth.GET(
      request("/api/test-auth", "GET", undefined, {
        authorization: `Bearer ${storedToken}`,
      })
    );

    expect(response.status).toBe(401);
  });

  it("rejects an existing browser session after its account is soft-deleted", async () => {
    currentSession = { ...identity, user: { ...identity.user, deletedAt: timestamp } };

    const response = await testAuth.GET(request("/api/test-auth"));

    expect(response.status).toBe(401);
  });

  it("keeps the GitHub identity when a user edits their display name", async () => {
    currentSession = identity;

    const response = await profile.PATCH(
      request("/api/user/profile", "PATCH", {
        name: "A new display name",
      })
    );

    expect(response.status).toBe(200);
    expect((await response.json()).user.name).toBe("A new display name");
    expect(updateValues).toHaveProperty("displayName", "A new display name");
    expect(updateValues).not.toHaveProperty("githubUsername");
  });

  it("keeps the generic auth profile writer disabled while GitHub identity uses the auth name", () => {
    expect(auth.options.disabledPaths).toContain("/update-user");
  });

  it.each(["isSuperAdmin", "tosAcceptedAt", "privacyAcceptedAt", "legalDocumentVersion"] as const)(
    "keeps %s under server control",
    (field) => {
      expect(auth.options.user?.additionalFields?.[field]?.input).toBe(false);
    }
  );

  it.each([{}, { tosAccepted: true }, { tosAccepted: "true", privacyAccepted: true }])(
    "requires two explicit consent flags for %j",
    async (body) => {
      currentSession = identity;

      const response = await consent.POST(request("/api/users/me/consent", "POST", body));

      expect(response.status).toBe(400);
      expect(db.update).not.toHaveBeenCalled();
    }
  );

  it("refuses to revoke a token belonging to another user", async () => {
    currentSession = identity;

    const response = await token.DELETE(request("/api/user/tokens/token", "DELETE"), {
      params: { tokenId },
    });

    expect(response.status).toBe(404);
    expect(deletePredicate && sql.sqlToQuery(deletePredicate).params).toEqual([tokenId, ownerId]);
  });

  it("exports only the signed-in user's data when another user's ID is supplied", async () => {
    currentSession = identity;

    const response = await privacy.POST(
      request("/api/user/privacy/export", "POST", {
        userId: otherUserId,
        email: "other@example.test",
      })
    );

    expect(response.status).toBe(202);
    expect(exportData).toHaveBeenCalledWith({ userId: ownerId, email: identity.user.email });
  });

  it("requires the export notification service to present the configured secret", async () => {
    const previousSecret = process.env.INTERNAL_API_SECRET;
    process.env.INTERNAL_API_SECRET = "export-notification-test";
    try {
      const response = await notify(
        request(
          "/api/internal/notifications",
          "POST",
          {},
          {
            "x-internal-secret": "incorrect-secret",
          }
        )
      );
      expect(response.status).toBe(401);
      expect(db.insert).not.toHaveBeenCalled();
    } finally {
      if (previousSecret === undefined) delete process.env.INTERNAL_API_SECRET;
      else process.env.INTERNAL_API_SECRET = previousSecret;
    }
  });

  it.each([
    ["GET", "/api/user/profile", profile.GET, "Failed to fetch user profile"],
    ["PATCH", "/api/user/profile", profile.PATCH, "Failed to update profile"],
    [
      "DELETE",
      "/api/user/account",
      account.DELETE,
      "Failed to delete account. Please contact support if the issue persists.",
    ],
    ["DELETE", "/api/user", user.DELETE, "Failed to delete account"],
    [
      "POST",
      "/api/user/privacy/export",
      privacy.POST,
      "Failed to initiate data export workflow. Please retry later.",
    ],
  ] as const)("omits internal errors from %s %s", async (method, path, handler, error) => {
    currentSession = identity;
    const internalError = new Error("private database or workflow diagnostics");
    selection = () => {
      throw internalError;
    };
    spyOn(db, "update").mockImplementation(() => {
      throw internalError;
    });
    if (handler === privacy.POST) exportData.mockRejectedValueOnce(internalError);

    const response = await handler(
      request(path, method, method === "PATCH" ? { name: "Display" } : undefined)
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error });
  });

  it("returns the saved display name and the unchanged GitHub login", async () => {
    currentSession = identity;
    selection = () => [
      {
        ...identity.user,
        displayName: "Saved name",
        githubUsername: "github-login",
      },
    ];
    const response = await profile.GET(request("/api/user/profile"));

    expect(response.status).toBe(200);
    expect((await response.json()).user).toMatchObject({
      name: "Saved name",
      githubUsername: "github-login",
    });
  });

  it("returns only aggregate counts for public contributor statistics", async () => {
    const response = await stats.GET(request("/api/users/unknown/stats"), {
      params: { userId: "unknown" },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      issues_solved: 0,
      prs_merged_total: 0,
      prs_merged_ai: 0,
      runs_triggered: 0,
    });
  });

  it("checks organization membership against the viewer's ID even for another user's stats", async () => {
    currentSession = identity;
    selection = (table, fields) =>
      table === users
        ? fields?.isSuperAdmin
          ? [{ isSuperAdmin: false }]
          : [{ id: otherUserId, githubUsername: "other" }]
        : [{ count: 1 }];
    const queries: SQL[] = [];
    spyOn(db, "execute").mockImplementation(((query: SQL) => {
      queries.push(query);
      return Promise.resolve([{ count: 1 }]);
    }) as unknown as typeof db.execute);

    const response = await stats.GET(request("/api/users/other/stats"), {
      params: { userId: otherUserId },
    });

    expect(response.status).toBe(200);
    expect(queries).toHaveLength(3);
    for (const query of queries) {
      const rendered = sql.sqlToQuery(query);
      expect(rendered.sql).toMatch(/"org_memberships"\."user_id" = \$\d+/);
      expect(rendered.params).toContain(ownerId);
    }
    const [ai, total, issues] = queries.map((query) => sql.sqlToQuery(query).sql);
    expect(ai).toContain("rn.repo_id = pr.repo_id");
    expect(total).toContain("rn.repo_id = pr.repo_id");
    expect(issues).toContain("pr.repo_id = i.repo_id");
    expect(issues).toContain("rn.repo_id = i.repo_id");
    expect(issues).toContain("run_for_pr.repo_id = pr.repo_id");
  });
});
