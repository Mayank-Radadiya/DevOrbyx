import { describe, expect, it, beforeEach } from "bun:test";
import crypto from "crypto";
import { NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, orgInvites, orgs, orgMemberships, scimTokens, users } from "@/db";
import {
  createScimToken,
  SCIM_USER_SCHEMA,
  SCIM_LIST_RESPONSE_SCHEMA,
  SCIM_ERROR_SCHEMA,
} from "@/lib/scim";
import {
  GET as listUsersGet,
  POST as provisionUserPost,
} from "@/app/api/scim/v2/[orgId]/Users/route";
import {
  GET as getUserGet,
  PATCH as patchUserPatch,
  DELETE as deleteUserDelete,
  PUT as putUserPut,
} from "@/app/api/scim/v2/[orgId]/Users/[userId]/route";

describe("Task 117: SCIM 2.0 API Endpoints (/api/scim/v2/[orgId]/Users)", () => {
  const orgId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const otherOrgId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const proOrgId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

  let bearerToken: string;

  beforeEach(async () => {
    // Reset test state
    await db.delete(scimTokens).where(eq(scimTokens.orgId, orgId));
    await db.delete(orgMemberships).where(eq(orgMemberships.orgId, orgId));
    await db.delete(orgInvites).where(eq(orgInvites.orgId, orgId));

    // Seed enterprise organization
    await db
      .insert(orgs)
      .values([
        {
          id: orgId,
          name: "Acme Enterprise Corp",
          slug: `acme-ent-${crypto.randomUUID()}`,
          plan: "enterprise",
        },
        {
          id: otherOrgId,
          name: "Other Enterprise Corp",
          slug: `other-ent-${crypto.randomUUID()}`,
          plan: "enterprise",
        },
        {
          id: proOrgId,
          name: "Pro Tier Org",
          slug: `pro-org-${crypto.randomUUID()}`,
          plan: "pro",
        },
      ])
      .onConflictDoUpdate({
        target: orgs.id,
        set: { plan: "enterprise" },
      });

    await db.update(orgs).set({ plan: "pro" }).where(eq(orgs.id, proOrgId));

    // Create valid SCIM Bearer token
    const tokenResult = await createScimToken(orgId);
    bearerToken = tokenResult.token;
  });

  describe("Authentication & Enterprise Tier Gating", () => {
    it("returns 401 Unauthorized with SCIM Error schema when Authorization header is missing", async () => {
      const req = new NextRequest(`https://devorbit.app/api/scim/v2/${orgId}/Users`);
      const res = await listUsersGet(req, { params: Promise.resolve({ orgId }) });

      expect(res.status).toBe(401);
      expect(res.headers.get("content-type")).toContain("application/scim+json");

      const body = await res.json();
      expect(body.schemas).toContain(SCIM_ERROR_SCHEMA);
      expect(body.status).toBe("401");
    });

    it("returns 401 Unauthorized with SCIM Error schema when Bearer token is invalid", async () => {
      const req = new NextRequest(`https://devorbit.app/api/scim/v2/${orgId}/Users`, {
        headers: {
          Authorization:
            "Bearer do_scim_invalidtoken000000000000000000000000000000000000000000000000000000",
        },
      });
      const res = await listUsersGet(req, { params: Promise.resolve({ orgId }) });

      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body.schemas).toContain(SCIM_ERROR_SCHEMA);
    });

    it("returns 403 Forbidden with SCIM Error schema if org is not on Enterprise plan", async () => {
      const proToken = await createScimToken(proOrgId);
      const req = new NextRequest(`https://devorbit.app/api/scim/v2/${proOrgId}/Users`, {
        headers: {
          Authorization: `Bearer ${proToken.token}`,
        },
      });
      const res = await listUsersGet(req, { params: Promise.resolve({ orgId: proOrgId }) });

      expect(res.status).toBe(403);
      const body = await res.json();
      expect(body.schemas).toContain(SCIM_ERROR_SCHEMA);
      expect(body.detail).toContain("Enterprise");
    });
  });

  describe("POST /Users — User Provisioning", () => {
    it("provisions a new user account and attaches them to the organization as viewer", async () => {
      const email = `scim.user.${Date.now()}@example.com`;
      const payload = {
        schemas: [SCIM_USER_SCHEMA],
        userName: email,
        name: {
          formatted: "Jane Doe",
          givenName: "Jane",
          familyName: "Doe",
        },
        emails: [
          {
            value: email,
            type: "work",
            primary: true,
          },
        ],
        active: true,
      };

      const req = new NextRequest(`https://devorbit.app/api/scim/v2/${orgId}/Users`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${bearerToken}`,
          "Content-Type": "application/scim+json",
        },
        body: JSON.stringify(payload),
      });

      const res = await provisionUserPost(req, { params: Promise.resolve({ orgId }) });

      expect(res.status).toBe(201);
      expect(res.headers.get("content-type")).toContain("application/scim+json");
      expect(res.headers.get("location")).toBeDefined();

      const body = await res.json();
      expect(body.schemas).toContain(SCIM_USER_SCHEMA);
      expect(body.userName).toBe(email);
      expect(body.active).toBe(true);
      expect(body.id).toBeDefined();

      // Verify user was inserted into users table
      const [dbUser] = await db.select().from(users).where(eq(users.id, body.id));
      expect(dbUser).toBeDefined();
      expect(dbUser.email).toBe(email);

      // Verify membership was created with role viewer
      const [membership] = await db
        .select()
        .from(orgMemberships)
        .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.userId, body.id)));
      expect(membership).toBeDefined();
      expect(membership.role).toBe("viewer");
    });

    it("provisions an existing DevOrbit user with a pending organization invite", async () => {
      const email = `existing.${Date.now()}@example.com`;

      // Pre-seed user in DB
      const [existingUser] = await db
        .insert(users)
        .values({
          email,
          githubUsername: `existing_${Date.now()}`,
          githubId: `scim_seed_${crypto.randomUUID()}`,
          emailVerified: true,
        })
        .returning();

      await db.insert(orgInvites).values({
        orgId,
        email,
        role: "viewer",
        token: crypto.randomUUID(),
        expiresAt: new Date(Date.now() + 60_000),
      });

      const payload = {
        schemas: [SCIM_USER_SCHEMA],
        userName: email,
        emails: [{ value: email, primary: true }],
        active: true,
      };

      const req = new NextRequest(`https://devorbit.app/api/scim/v2/${orgId}/Users`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${bearerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const res = await provisionUserPost(req, { params: Promise.resolve({ orgId }) });

      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.id).toBe(existingUser.id);
      expect(body.userName).toBe(email);

      // Verify attached to org
      const [membership] = await db
        .select()
        .from(orgMemberships)
        .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.userId, existingUser.id)));
      expect(membership).toBeDefined();
    });

    it("returns 400 Bad Request when email/userName is missing", async () => {
      const payload = {
        schemas: [SCIM_USER_SCHEMA],
        name: { formatted: "No Email User" },
      };

      const req = new NextRequest(`https://devorbit.app/api/scim/v2/${orgId}/Users`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${bearerToken}`,
          "Content-Type": "application/scim+json",
        },
        body: JSON.stringify(payload),
      });

      const res = await provisionUserPost(req, { params: Promise.resolve({ orgId }) });

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.schemas).toContain(SCIM_ERROR_SCHEMA);
    });
  });

  describe("GET /Users — Search and List Users", () => {
    it("returns a paginated list of organization members adhering to SCIM ListResponse schema", async () => {
      // Seed two members
      const [u1] = await db
        .insert(users)
        .values({
          email: `u1.${Date.now()}@example.com`,
          githubUsername: `u1_${Date.now()}`,
          githubId: `scim_u1_${crypto.randomUUID()}`,
        })
        .returning();

      const [u2] = await db
        .insert(users)
        .values({
          email: `u2.${Date.now()}@example.com`,
          githubUsername: `u2_${Date.now()}`,
          githubId: `scim_u2_${crypto.randomUUID()}`,
        })
        .returning();

      await db.insert(orgMemberships).values([
        { orgId, userId: u1.id, role: "viewer" },
        { orgId, userId: u2.id, role: "viewer" },
      ]);

      const req = new NextRequest(
        `https://devorbit.app/api/scim/v2/${orgId}/Users?startIndex=1&count=10`,
        {
          headers: {
            Authorization: `Bearer ${bearerToken}`,
          },
        }
      );

      const res = await listUsersGet(req, { params: Promise.resolve({ orgId }) });

      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("application/scim+json");

      const body = await res.json();
      expect(body.schemas).toContain(SCIM_LIST_RESPONSE_SCHEMA);
      expect(body.totalResults).toBeGreaterThanOrEqual(2);
      expect(body.startIndex).toBe(1);
      expect(body.Resources).toBeDefined();
      expect(body.Resources.length).toBeGreaterThanOrEqual(2);

      const userResource = body.Resources.find((r: any) => r.id === u1.id);
      expect(userResource).toBeDefined();
      expect(userResource.schemas).toContain(SCIM_USER_SCHEMA);
      expect(userResource.emails[0].value).toBe(u1.email);
    });

    it("filters users by userName/email via SCIM filter parameter", async () => {
      const targetEmail = `filter.target.${Date.now()}@example.com`;
      const [targetUser] = await db
        .insert(users)
        .values({
          email: targetEmail,
          githubUsername: `target_${Date.now()}`,
          githubId: `scim_target_${crypto.randomUUID()}`,
        })
        .returning();

      await db.insert(orgMemberships).values({
        orgId,
        userId: targetUser.id,
        role: "viewer",
      });

      const filterUrl = `https://devorbit.app/api/scim/v2/${orgId}/Users?filter=userName%20eq%20%22${encodeURIComponent(targetEmail)}%22`;
      const req = new NextRequest(filterUrl, {
        headers: {
          Authorization: `Bearer ${bearerToken}`,
        },
      });

      const res = await listUsersGet(req, { params: Promise.resolve({ orgId }) });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.totalResults).toBe(1);
      expect(body.Resources.length).toBe(1);
      expect(body.Resources[0].id).toBe(targetUser.id);
      expect(body.Resources[0].userName).toBe(targetEmail);
    });
  });

  describe("GET, PATCH, DELETE /Users/[userId] — The Okta De-provisioning Test", () => {
    it("The Okta De-provisioning Test: PATCH active=false instantly revokes organization membership and preserves global user", async () => {
      // 1. Seed user belonging to enterprise org and another org
      const email = `offboarding.employee.${Date.now()}@example.com`;
      const [employee] = await db
        .insert(users)
        .values({
          email,
          githubUsername: `offboard_user_${Date.now()}`,
          githubId: `scim_offboard_${crypto.randomUUID()}`,
        })
        .returning();

      // Member of primary org
      await db.insert(orgMemberships).values({
        orgId,
        userId: employee.id,
        role: "viewer",
      });

      // Member of secondary org (to verify de-provisioning isolation)
      await db.insert(orgMemberships).values({
        orgId: otherOrgId,
        userId: employee.id,
        role: "contributor",
      });

      // 2. Dispatch Okta SCIM 2.0 PATCH payload setting active: false
      const patchPayload = {
        schemas: ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
        Operations: [
          {
            op: "replace",
            path: "active",
            value: false,
          },
        ],
      };

      const patchReq = new NextRequest(
        `https://devorbit.app/api/scim/v2/${orgId}/Users/${employee.id}`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${bearerToken}`,
            "Content-Type": "application/scim+json",
          },
          body: JSON.stringify(patchPayload),
        }
      );

      const patchRes = await patchUserPatch(patchReq, {
        params: Promise.resolve({ orgId, userId: employee.id }),
      });

      // 3. Assert HTTP 200 OK and active: false in SCIM response
      expect(patchRes.status).toBe(200);
      expect(patchRes.headers.get("content-type")).toContain("application/scim+json");

      const resBody = await patchRes.json();
      expect(resBody.id).toBe(employee.id);
      expect(resBody.active).toBe(false);

      // 4. Assert that user's membership to that specific organization is instantly destroyed
      const [primaryMembership] = await db
        .select()
        .from(orgMemberships)
        .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.userId, employee.id)));
      expect(primaryMembership).toBeUndefined();

      // 5. Assert that user's membership in OTHER organization is unaffected (Isolation)
      const [otherMembership] = await db
        .select()
        .from(orgMemberships)
        .where(and(eq(orgMemberships.orgId, otherOrgId), eq(orgMemberships.userId, employee.id)));
      expect(otherMembership).toBeDefined();

      // 6. Assert global user account is NOT deleted
      const [userInDb] = await db.select().from(users).where(eq(users.id, employee.id));
      expect(userInDb).toBeDefined();
    });

    it("DELETE /Users/[userId] removes organization membership and returns 204 No Content", async () => {
      const email = `delete.user.${Date.now()}@example.com`;
      const [userToDelete] = await db
        .insert(users)
        .values({
          email,
          githubUsername: `del_user_${Date.now()}`,
          githubId: `scim_del_${crypto.randomUUID()}`,
        })
        .returning();

      await db.insert(orgMemberships).values({
        orgId,
        userId: userToDelete.id,
        role: "viewer",
      });

      const delReq = new NextRequest(
        `https://devorbit.app/api/scim/v2/${orgId}/Users/${userToDelete.id}`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${bearerToken}`,
          },
        }
      );

      const delRes = await deleteUserDelete(delReq, {
        params: Promise.resolve({ orgId, userId: userToDelete.id }),
      });

      expect(delRes.status).toBe(204);

      // Membership is gone
      const [membership] = await db
        .select()
        .from(orgMemberships)
        .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.userId, userToDelete.id)));
      expect(membership).toBeUndefined();

      // User still exists globally
      const [persistedUser] = await db.select().from(users).where(eq(users.id, userToDelete.id));
      expect(persistedUser).toBeDefined();
    });

    it("GET /Users/[userId] returns single user with 200 OK or 404 if not found", async () => {
      const [u] = await db
        .insert(users)
        .values({
          email: `get.user.${Date.now()}@example.com`,
          githubUsername: `get_user_${Date.now()}`,
          githubId: `scim_get_${crypto.randomUUID()}`,
        })
        .returning();

      await db.insert(orgMemberships).values({
        orgId,
        userId: u.id,
        role: "viewer",
      });

      const req = new NextRequest(`https://devorbit.app/api/scim/v2/${orgId}/Users/${u.id}`, {
        headers: {
          Authorization: `Bearer ${bearerToken}`,
        },
      });

      const res = await getUserGet(req, {
        params: Promise.resolve({ orgId, userId: u.id }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.id).toBe(u.id);
      expect(body.active).toBe(true);

      // Non-existent user returns 404
      const notFoundReq = new NextRequest(
        `https://devorbit.app/api/scim/v2/${orgId}/Users/00000000-0000-0000-0000-000000000000`,
        {
          headers: {
            Authorization: `Bearer ${bearerToken}`,
          },
        }
      );
      const notFoundRes = await getUserGet(notFoundReq, {
        params: Promise.resolve({ orgId, userId: "00000000-0000-0000-0000-000000000000" }),
      });
      expect(notFoundRes.status).toBe(404);
    });

    it("PUT /Users/[userId] updates user representation and active status", async () => {
      const [u] = await db
        .insert(users)
        .values({
          email: `put.user.${Date.now()}@example.com`,
          githubUsername: `put_user_${Date.now()}`,
          githubId: `scim_put_${crypto.randomUUID()}`,
        })
        .returning();

      await db.insert(orgMemberships).values({
        orgId,
        userId: u.id,
        role: "viewer",
      });

      const putPayload = {
        schemas: [SCIM_USER_SCHEMA],
        userName: u.email,
        active: false,
      };

      const putReq = new NextRequest(`https://devorbit.app/api/scim/v2/${orgId}/Users/${u.id}`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${bearerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(putPayload),
      });

      const putRes = await putUserPut(putReq, {
        params: Promise.resolve({ orgId, userId: u.id }),
      });

      expect(putRes.status).toBe(200);
      const body = await putRes.json();
      expect(body.id).toBe(u.id);
      expect(body.active).toBe(false);
    });
  });
});
