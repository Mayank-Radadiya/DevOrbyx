import { afterEach, describe, expect, it, spyOn, beforeEach } from "bun:test";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, orgs, orgMemberships, scimTokens, users } from "@/db";
import { auth } from "@/lib/auth";
import {
  GET as getScimTokensGet,
  POST as createScimTokenPost,
} from "@/app/api/orgs/[orgId]/scim/tokens/route";
import { DELETE as revokeScimTokenDelete } from "@/app/api/orgs/[orgId]/scim/tokens/[tokenId]/route";

// bun spyOn mutates the shared module namespace; restore so mocks do not
// leak into other test files during a full-suite run.
const spies: any[] = [];
const trackedSpyOn: typeof spyOn = ((obj: any, key: string) => {
  const mock = spyOn(obj, key);
  spies.push(mock);
  return mock;
}) as typeof spyOn;

afterEach(() => {
  for (const mock of spies) mock.mockRestore();
  spies.length = 0;
});

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

describe("Task 117: SCIM Admin Token Management API (/api/orgs/[orgId]/scim/tokens)", () => {
  const enterpriseOrgId = "99999999-9999-4999-8999-999999999999";
  const proOrgId = "88888888-8888-4888-8888-888888888888";
  const ownerUserId = "77777777-7777-4777-8777-777777777777";
  const viewerUserId = "66666666-6666-4666-8666-666666666666";

  const mockOwnerUser = {
    id: ownerUserId,
    email: "owner@enterprise.com",
    name: "Enterprise Owner",
    githubId: "gh_owner_999",
    githubUsername: "ent_owner",
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockViewerUser = {
    id: viewerUserId,
    email: "viewer@enterprise.com",
    name: "Enterprise Viewer",
    githubId: "gh_viewer_999",
    githubUsername: "ent_viewer",
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockSession = {
    id: "sess_scim_owner",
    userId: ownerUserId,
    token: "mock_session_token",
    expiresAt: new Date(Date.now() + 3600000),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    // Seed test users
    await db
      .insert(users)
      .values([
        {
          id: ownerUserId,
          email: mockOwnerUser.email,
          githubUsername: mockOwnerUser.githubUsername,
          githubId: mockOwnerUser.githubId,
        },
        {
          id: viewerUserId,
          email: mockViewerUser.email,
          githubUsername: mockViewerUser.githubUsername,
          githubId: mockViewerUser.githubId,
        },
      ])
      .onConflictDoNothing();

    // Seed orgs
    await db
      .insert(orgs)
      .values([
        {
          id: enterpriseOrgId,
          name: "Acme SCIM Org",
          slug: `acme-scim-${crypto.randomUUID()}`,
          plan: "enterprise",
        },
        {
          id: proOrgId,
          name: "Pro SCIM Org",
          slug: `pro-scim-${crypto.randomUUID()}`,
          plan: "pro",
        },
      ])
      .onConflictDoUpdate({
        target: orgs.id,
        set: { plan: "enterprise" },
      });

    await db.update(orgs).set({ plan: "pro" }).where(eq(orgs.id, proOrgId));

    // Seed memberships
    await db
      .insert(orgMemberships)
      .values([
        {
          orgId: enterpriseOrgId,
          userId: ownerUserId,
          role: "owner",
        },
        {
          orgId: enterpriseOrgId,
          userId: viewerUserId,
          role: "viewer",
        },
        {
          orgId: proOrgId,
          userId: ownerUserId,
          role: "owner",
        },
      ])
      .onConflictDoNothing();

    // Default mock: owner logged in
    trackedSpyOn(authApi, "getSession").mockImplementation(async () => ({
      user: mockOwnerUser,
      session: mockSession,
    }));
  });

  it("GET /api/orgs/[orgId]/scim/tokens returns active token metadata and Base URL for Enterprise org owner", async () => {
    const req = new NextRequest(`https://devorbit.app/api/orgs/${enterpriseOrgId}/scim/tokens`);
    const res = await getScimTokensGet(req, {
      params: Promise.resolve({ orgId: enterpriseOrgId }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.baseUrl).toContain(`/api/scim/v2/${enterpriseOrgId}`);
    expect(body.isEnterprise).toBe(true);
  });

  it("POST /api/orgs/[orgId]/scim/tokens generates a new SCIM token and returns raw secret once", async () => {
    const req = new NextRequest(`https://devorbit.app/api/orgs/${enterpriseOrgId}/scim/tokens`, {
      method: "POST",
    });
    const res = await createScimTokenPost(req, {
      params: Promise.resolve({ orgId: enterpriseOrgId }),
    });

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.token).toBeDefined();
    expect(body.token.startsWith("do_scim_")).toBe(true);
    expect(body.prefix).toBe(body.token.slice(0, 16));
    expect(body.baseUrl).toContain(`/api/scim/v2/${enterpriseOrgId}`);

    // Verify in DB that only hash is stored
    const [stored] = await db.select().from(scimTokens).where(eq(scimTokens.id, body.id));
    expect(stored).toBeDefined();
    expect(stored.tokenHash).not.toBe(body.token);
  });

  it("POST /api/orgs/[orgId]/scim/tokens rejects non-enterprise organizations with 403 Forbidden", async () => {
    const req = new NextRequest(`https://devorbit.app/api/orgs/${proOrgId}/scim/tokens`, {
      method: "POST",
    });
    const res = await createScimTokenPost(req, { params: Promise.resolve({ orgId: proOrgId }) });

    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toContain("Enterprise");
  });

  it("rejects non-owner roles (viewer) with 403 Forbidden", async () => {
    trackedSpyOn(authApi, "getSession").mockImplementation(async () => ({
      user: mockViewerUser,
      session: { ...mockSession, userId: viewerUserId },
    }));

    const req = new NextRequest(`https://devorbit.app/api/orgs/${enterpriseOrgId}/scim/tokens`, {
      method: "POST",
    });
    const res = await createScimTokenPost(req, {
      params: Promise.resolve({ orgId: enterpriseOrgId }),
    });

    expect(res.status).toBe(403);
  });

  it("DELETE /api/orgs/[orgId]/scim/tokens/[tokenId] revokes the active token", async () => {
    // Generate token first
    const createReq = new NextRequest(
      `https://devorbit.app/api/orgs/${enterpriseOrgId}/scim/tokens`,
      {
        method: "POST",
      }
    );
    const createRes = await createScimTokenPost(createReq, {
      params: Promise.resolve({ orgId: enterpriseOrgId }),
    });
    const created = await createRes.json();

    const delReq = new NextRequest(
      `https://devorbit.app/api/orgs/${enterpriseOrgId}/scim/tokens/${created.id}`,
      { method: "DELETE" }
    );
    const delRes = await revokeScimTokenDelete(delReq, {
      params: Promise.resolve({ orgId: enterpriseOrgId, tokenId: created.id }),
    });

    expect(delRes.status).toBe(200);
    const delBody = await delRes.json();
    expect(delBody.success).toBe(true);

    // Verify token is deleted
    const [stored] = await db.select().from(scimTokens).where(eq(scimTokens.id, created.id));
    expect(stored).toBeUndefined();
  });
});
