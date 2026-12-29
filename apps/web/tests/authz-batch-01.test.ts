import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { NextRequest } from "next/server";
import * as authRoute from "@/app/api/auth/[...all]/route";
import * as login from "@/app/api/auth/login/route";
import * as acceptInvite from "@/app/api/invites/[token]/accept/route";
import * as orgs from "@/app/api/orgs/route";
import * as org from "@/app/api/orgs/[orgId]/route";
import * as invites from "@/app/api/orgs/[orgId]/invites/route";
import * as invite from "@/app/api/orgs/[orgId]/invites/[inviteId]/route";
import * as members from "@/app/api/orgs/[orgId]/members/route";
import * as member from "@/app/api/orgs/[orgId]/members/[userId]/route";
import * as onboarding from "@/app/api/orgs/[orgId]/onboarding/route";
import * as sso from "@/app/api/orgs/[orgId]/settings/sso/route";
import * as connection from "@/app/api/orgs/[orgId]/settings/sso/[connectionId]/route";
import * as testRbac from "@/app/api/orgs/[orgId]/test-rbac/route";
import { db } from "@/db";
import { auth } from "@/lib/auth";
import * as redisCache from "@/lib/redis-cache";
import * as rateLimit from "@/lib/rate-limit";
import * as connections from "@/lib/sso/connections";

const userId = "a1111111-1111-4111-8111-111111111111";
const orgId = "b1111111-1111-4111-8111-111111111111";
const otherOrgId = "c1111111-1111-4111-8111-111111111111";
const resourceUrl = "/api/orgs/" + orgId;
const params = Promise.resolve({ orgId, userId, inviteId: userId, connectionId: userId });
const now = new Date();
const session = {
  user: {
    id: userId,
    email: "viewer@example.test",
    emailVerified: true,
    name: "Viewer",
    image: null,
    githubId: "1",
    isSuperAdmin: false,
    createdAt: now,
    updatedAt: now,
  },
  session: {
    id: userId,
    userId,
    token: "mock-session",
    expiresAt: new Date(now.getTime() + 60_000),
    createdAt: now,
    updatedAt: now,
  },
};

const tenantRoutes = [
  ["GET", "", org.GET],
  ["PATCH", "", org.PATCH],
  ["DELETE", "", org.DELETE],
  ["GET", "/invites", invites.GET],
  ["POST", "/invites", invites.POST],
  ["DELETE", "/invites/" + userId, invite.DELETE],
  ["GET", "/members", members.GET],
  ["POST", "/members", members.POST],
  ["PATCH", "/members/" + userId, member.PATCH],
  ["DELETE", "/members/" + userId, member.DELETE],
  ["PATCH", "/onboarding", onboarding.PATCH],
  ["GET", "/settings/sso", sso.GET],
  ["POST", "/settings/sso", sso.POST],
  ["PATCH", "/settings/sso/" + userId, connection.PATCH],
  ["DELETE", "/settings/sso/" + userId, connection.DELETE],
  ["GET", "/test-rbac", testRbac.GET],
] as const;

const spies: Array<{ mockRestore(): void }> = [];

afterEach(() => {
  while (spies.length) spies.pop()?.mockRestore();
});

function request(path: string, method = "GET") {
  return new NextRequest("http://localhost:3000" + path, { method });
}

describe("Batch 1 route access", () => {
  for (const [method, path, handler] of tenantRoutes) {
    const url = "/api/orgs/" + orgId + path;

    it(method + " " + path + " denies a signed-out caller", async () => {
      spies.push(spyOn(auth.api, "getSession").mockResolvedValue(null));

      expect((await handler(request(url, method), { params })).status).toBe(401);
    });

    it(method + " " + path + " denies an owner of a different organization", async () => {
      spies.push(spyOn(auth.api, "getSession").mockResolvedValue(session));
      spies.push(spyOn(redisCache, "getCache").mockResolvedValue(null));
      spies.push(spyOn(redisCache, "setCache").mockResolvedValue(undefined));
      spies.push(
        spyOn(db, "select").mockImplementationOnce((() => ({
          from: () => ({
            where: () => ({
              limit: async () => [{ orgId: otherOrgId, role: "owner" }],
            }),
          }),
        })) as never)
      );

      expect((await handler(request(url, method), { params })).status).toBe(403);
    });
  }

  it("denies access once a membership is removed even if Redis still contains it", async () => {
    spies.push(spyOn(auth.api, "getSession").mockResolvedValue(session));
    spies.push(spyOn(redisCache, "getCache").mockResolvedValue([{ orgId, role: "owner" }]));
    spies.push(
      spyOn(db, "select").mockImplementationOnce((() => ({
        from: () => ({
          where: () => ({
            limit: async () => [],
          }),
        }),
      })) as never)
    );

    const res = await testRbac.GET(request("/api/orgs/" + orgId + "/test-rbac"), { params });
    expect(res.status).toBe(403);
  });

  it.each([
    ["GET", "", org.GET],
    ["PATCH", "", org.PATCH],
    ["DELETE", "", org.DELETE],
    ["PATCH", "/onboarding", onboarding.PATCH],
  ] as const)("%s %s does not expose database error details", async (method, path, handler) => {
    spies.push(spyOn(auth.api, "getSession").mockResolvedValue(session));
    spies.push(
      spyOn(db, "select").mockImplementationOnce((() => ({
        from: () => ({ where: () => ({ limit: async () => [{ orgId, role: "owner" }] }) }),
      })) as never)
    );
    const internalError = new Error("database-only diagnostic");
    spies.push(
      spyOn(db, method === "PATCH" ? "update" : "select").mockImplementation(() => {
        throw internalError;
      })
    );

    const req = new NextRequest("http://localhost:3000" + resourceUrl + path, {
      method,
      ...(method === "PATCH" ? { body: JSON.stringify({ onboardingCompleted: true }) } : {}),
    });
    const res = await handler(req, { params });

    expect(res.status).toBe(500);
    expect(Object.keys(await res.json())).toEqual(["error"]);
  });

  it("requires sign-in to list organizations", async () => {
    spies.push(spyOn(auth.api, "getSession").mockResolvedValue(null));
    expect((await orgs.GET(request("/api/orgs"))).status).toBe(401);
  });

  it("requires sign-in to create an organization", async () => {
    spies.push(spyOn(auth.api, "getSession").mockResolvedValue(null));
    expect((await orgs.POST(request("/api/orgs", "POST"))).status).toBe(401);
  });

  it("requires sign-in to accept an invitation", async () => {
    spies.push(spyOn(auth.api, "getSession").mockResolvedValue(null));
    expect(
      (
        await acceptInvite.POST(request("/api/invites/sample/accept", "POST"), {
          params: { token: "sample" },
        })
      ).status
    ).toBe(401);
  });

  it("denies a signed-in address that does not match the invitation", async () => {
    spies.push(spyOn(auth.api, "getSession").mockResolvedValue(session));
    spies.push(
      spyOn(db, "transaction").mockImplementation((async (run: (tx: unknown) => unknown) =>
        run({
          select: () => ({
            from: () => ({
              where: () => ({
                limit: async () => [
                  { email: "recipient@example.test", expiresAt: new Date(Date.now() + 60_000) },
                ],
              }),
            }),
          }),
        })) as never)
    );

    const res = await acceptInvite.POST(request("/api/invites/sample/accept", "POST"), {
      params: { token: "sample" },
    });

    expect(res.status).toBe(403);
  });

  it("does not expose database errors when accepting an invitation", async () => {
    spies.push(spyOn(auth.api, "getSession").mockResolvedValue(session));
    spies.push(spyOn(db, "transaction").mockRejectedValue(new Error("database-only diagnostic")));

    const res = await acceptInvite.POST(request("/api/invites/sample/accept", "POST"), {
      params: { token: "sample" },
    });

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Failed to accept invitation" });
  });

  it("requires a verified address before processing an invitation", async () => {
    spies.push(
      spyOn(auth.api, "getSession").mockResolvedValue({
        ...session,
        user: { ...session.user, emailVerified: false },
      })
    );

    expect(
      (
        await acceptInvite.POST(request("/api/invites/sample/accept", "POST"), {
          params: { token: "" },
        })
      ).status
    ).toBe(403);
  });
});

describe("Public authentication responses", () => {
  it("returns an empty session to a signed-out visitor", async () => {
    const res = await authRoute.GET(request("/api/auth/get-session"));
    expect(res.status).toBe(200);
    expect(await res.json()).toBeNull();
  });

  it("keeps server-managed identity fields outside the generic profile update endpoint", async () => {
    const res = await authRoute.POST(request("/api/auth/update-user", "POST"));
    expect(res.status).toBe(404);
  });

  it("leaves GitHub email verification to the provider", async () => {
    spies.push(spyOn(connections, "isSsoEnforcedForEmail").mockResolvedValue(false));

    const mapped = await auth.options.socialProviders?.github.mapProfileToUser?.({
      id: 1234,
      login: "sample",
      name: "Sample",
      email: "sample@example.test",
    } as never);

    expect(mapped).toBeDefined();
    expect(mapped).not.toHaveProperty("emailVerified");
  });

  it("marks authorization and consent metadata as server-managed", () => {
    const fields = auth.options.user?.additionalFields;
    expect(fields?.isSuperAdmin.input).toBe(false);
    expect(fields?.tosAcceptedAt.input).toBe(false);
    expect(fields?.privacyAcceptedAt.input).toBe(false);
    expect(fields?.legalDocumentVersion.input).toBe(false);
  });

  it("refuses the retired demo fixture without returning a user object", async () => {
    spies.push(
      spyOn(rateLimit, "rateLimit").mockResolvedValue({
        allowed: true,
        limit: 5,
        remaining: 4,
        reset: 60,
        retryAfter: 0,
        tier: "auth",
        identifier: "local-test",
        exempt: false,
      })
    );
    const req = new NextRequest("http://localhost:3000/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "demo@devorbit.io", password: "ValidPassword123!" }),
    });

    const res = await login.POST(req);
    expect(res.status).toBe(401);
    expect(Object.keys(await res.json()).sort()).toEqual(["error", "message"]);
  });

  it.each(["GET", "POST"] as const)(
    "returns only an error and message for public login %s",
    async (method) => {
      spies.push(
        spyOn(rateLimit, "rateLimit").mockResolvedValue({
          allowed: true,
          limit: 5,
          remaining: 4,
          reset: 60,
          retryAfter: 0,
          tier: "auth",
          identifier: "local-test",
          exempt: false,
        })
      );
      const res = await login[method](request("/api/auth/login", method));
      expect(res.status).toBe(401);
      expect(Object.keys(await res.json()).sort()).toEqual(["error", "message"]);
      expect(res.headers.get("set-cookie")).toBeNull();
    }
  );
});
