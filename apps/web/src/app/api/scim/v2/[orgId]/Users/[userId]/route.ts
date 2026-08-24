import { NextResponse, type NextRequest } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { db, orgMemberships, users } from "@/db";
import {
  createScimError,
  createScimResponse,
  extractBearerToken,
  getScimBaseUrl,
  parseScimUserPayload,
  toScimUser,
  verifyScimToken,
} from "@/lib/scim";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{
    orgId: string;
    userId: string;
  }>;
}

/**
 * GET /api/scim/v2/[orgId]/Users/[userId]
 *
 * Fetches a single user's SCIM representation for the organization.
 */
export async function GET(req: NextRequest, { params }: RouteContext) {
  const { orgId, userId } = await params;
  const rawToken = extractBearerToken(req);

  // 1. Authenticate SCIM Bearer token
  const auth = await verifyScimToken(rawToken, orgId);
  if (!auth.valid || !auth.org) {
    return createScimError(auth.statusCode || 401, auth.error || "Unauthorized");
  }

  const baseUrl = getScimBaseUrl(req);

  try {
    // 2. Fetch user
    const [user] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.deletedAt)))
      .limit(1);

    if (!user) {
      return createScimError(404, `User with ID ${userId} not found`, "notFound");
    }

    // 3. Check membership in this organization
    const [membership] = await db
      .select()
      .from(orgMemberships)
      .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.userId, userId)))
      .limit(1);

    const isActive = Boolean(membership);

    return createScimResponse(toScimUser(user, orgId, baseUrl, isActive), 200);
  } catch {
    return createScimError(500, "Internal error retrieving SCIM user");
  }
}

/**
 * PATCH /api/scim/v2/[orgId]/Users/[userId]
 *
 * SCIM 2.0 User Update & De-provisioning endpoint.
 * Handles operations like { op: "replace", path: "active", value: false } to immediately
 * revoke organization membership while preserving global user identity.
 */
export async function PATCH(req: NextRequest, { params }: RouteContext) {
  const { orgId, userId } = await params;
  const rawToken = extractBearerToken(req);

  // 1. Authenticate SCIM Bearer token
  const auth = await verifyScimToken(rawToken, orgId);
  if (!auth.valid || !auth.org) {
    return createScimError(auth.statusCode || 401, auth.error || "Unauthorized");
  }

  const baseUrl = getScimBaseUrl(req);

  // 2. Parse PATCH body
  let body: any;
  try {
    body = await req.json();
  } catch {
    return createScimError(400, "Invalid JSON payload in SCIM PATCH request");
  }

  try {
    // 3. Verify user exists
    const [user] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.deletedAt)))
      .limit(1);

    if (!user) {
      return createScimError(404, `User with ID ${userId} not found`, "notFound");
    }

    // 4. Check existing org membership
    const [membership] = await db
      .select()
      .from(orgMemberships)
      .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.userId, userId)))
      .limit(1);

    let isActive = Boolean(membership);

    // 5. Process Operations array (RFC 7644 Section 3.5.2)
    const operations = Array.isArray(body?.Operations) ? body.Operations : [];

    for (const op of operations) {
      const opType = (op.op || "").toLowerCase();
      const path = (op.path || "").toLowerCase().trim();
      const value = op.value;

      if (opType === "replace" || opType === "add") {
        // Case A: path is "active" -> value is boolean
        if (path === "active") {
          const targetActive =
            typeof value === "boolean" ? value : String(value).toLowerCase() === "true";
          if (targetActive === false) {
            // Revoke organization membership (de-provision from org)
            await db
              .delete(orgMemberships)
              .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.userId, userId)));
            isActive = false;
          } else {
            // Re-activate membership
            if (!membership) {
              await db.insert(orgMemberships).values({
                orgId,
                userId,
                role: "viewer",
              });
            }
            isActive = true;
          }
        }
        // Case B: path is empty or omitted, value is an object { active: false, ... }
        else if ((!path || path === "") && typeof value === "object" && value !== null) {
          if ("active" in value) {
            const targetActive =
              typeof value.active === "boolean"
                ? value.active
                : String(value.active).toLowerCase() === "true";

            if (targetActive === false) {
              await db
                .delete(orgMemberships)
                .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.userId, userId)));
              isActive = false;
            } else {
              if (!membership) {
                await db.insert(orgMemberships).values({
                  orgId,
                  userId,
                  role: "viewer",
                });
              }
              isActive = true;
            }
          }
        }
      } else if (opType === "remove") {
        if (path === "active") {
          // Setting active to false on removal
          await db
            .delete(orgMemberships)
            .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.userId, userId)));
          isActive = false;
        }
      }
    }

    return createScimResponse(toScimUser(user, orgId, baseUrl, isActive), 200);
  } catch {
    return createScimError(500, "Internal error updating SCIM user");
  }
}

/**
 * DELETE /api/scim/v2/[orgId]/Users/[userId]
 *
 * SCIM 2.0 User De-provisioning endpoint.
 * Removes the user's membership strictly from the organization associated with the SCIM token.
 */
export async function DELETE(req: NextRequest, { params }: RouteContext) {
  const { orgId, userId } = await params;
  const rawToken = extractBearerToken(req);

  // 1. Authenticate SCIM Bearer token
  const auth = await verifyScimToken(rawToken, orgId);
  if (!auth.valid || !auth.org) {
    return createScimError(auth.statusCode || 401, auth.error || "Unauthorized");
  }

  try {
    // 2. Remove org membership only
    const deleted = await db
      .delete(orgMemberships)
      .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.userId, userId)))
      .returning({ id: orgMemberships.id });

    if (deleted.length === 0) {
      // User wasn't a member or already de-provisioned
      // Check if user exists in DB at all to differentiate 404 from success
      const [user] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, userId), isNull(users.deletedAt)))
        .limit(1);

      if (!user) {
        return createScimError(404, `User with ID ${userId} not found`, "notFound");
      }
    }

    return new NextResponse(null, { status: 204 });
  } catch {
    return createScimError(500, "Internal error de-provisioning SCIM user");
  }
}

/**
 * PUT /api/scim/v2/[orgId]/Users/[userId]
 *
 * SCIM 2.0 User Full Replacement endpoint.
 */
export async function PUT(req: NextRequest, { params }: RouteContext) {
  const { orgId, userId } = await params;
  const rawToken = extractBearerToken(req);

  // 1. Authenticate SCIM Bearer token
  const auth = await verifyScimToken(rawToken, orgId);
  if (!auth.valid || !auth.org) {
    return createScimError(auth.statusCode || 401, auth.error || "Unauthorized");
  }

  const baseUrl = getScimBaseUrl(req);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return createScimError(400, "Invalid JSON payload in SCIM PUT request");
  }

  const parsed = parseScimUserPayload(body);

  try {
    const [user] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.deletedAt)))
      .limit(1);

    if (!user) {
      return createScimError(404, `User with ID ${userId} not found`, "notFound");
    }

    let isActive = parsed.active;

    if (parsed.active === false) {
      await db
        .delete(orgMemberships)
        .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.userId, userId)));
      isActive = false;
    } else {
      const [membership] = await db
        .select()
        .from(orgMemberships)
        .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.userId, userId)))
        .limit(1);

      if (!membership) {
        await db.insert(orgMemberships).values({
          orgId,
          userId,
          role: "viewer",
        });
      }
      isActive = true;
    }

    return createScimResponse(toScimUser(user, orgId, baseUrl, isActive), 200);
  } catch {
    return createScimError(500, "Internal error updating SCIM user");
  }
}
