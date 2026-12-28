import { NextResponse, type NextRequest } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, orgMemberships, users, type User } from "@/db";
import { isValidUuid } from "@/lib/rbac";
import {
  createScimError,
  createScimResponse,
  extractBearerToken,
  getScimBaseUrl,
  toScimUser,
  verifyScimToken,
} from "@/lib/scim";
import {
  reactivateScimMembership,
  removeScimMembership,
  scimRemovalError,
} from "@/lib/scim-memberships";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ orgId: string; userId: string }>;
}

const patchSchema = z.object({
  Operations: z
    .array(z.object({ op: z.string(), path: z.string().optional(), value: z.unknown() }))
    .default([]),
});

function userNotFound() {
  return createScimError(404, "User not found in this organization", "notFound");
}

async function findDirectoryUser(orgId: string, userId: string): Promise<User | undefined> {
  const [entry] = await db
    .select({ user: users })
    .from(orgMemberships)
    .innerJoin(users, eq(orgMemberships.userId, users.id))
    .where(
      and(
        eq(orgMemberships.orgId, orgId),
        eq(orgMemberships.userId, userId),
        isNull(users.deletedAt)
      )
    )
    .limit(1);
  return entry?.user;
}

/** Reads a SCIM user belonging to the authenticated organization's directory. */
export async function GET(req: NextRequest, { params }: RouteContext) {
  const { orgId, userId } = await params;
  const auth = await verifyScimToken(extractBearerToken(req), orgId);
  if (!auth.valid || !auth.org) {
    return createScimError(auth.statusCode || 401, auth.error || "Unauthorized");
  }
  if (!isValidUuid(userId)) return userNotFound();

  try {
    const user = await findDirectoryUser(orgId, userId);
    if (!user) return userNotFound();

    return createScimResponse(toScimUser(user, orgId, getScimBaseUrl(req)), 200);
  } catch {
    return createScimError(500, "Internal error retrieving SCIM user");
  }
}

function patchedActiveState(operations: z.infer<typeof patchSchema>["Operations"]) {
  let active: boolean | undefined;
  for (const { op, path, value } of operations) {
    const operation = op.toLowerCase();
    const attribute = path?.trim().toLowerCase();
    if (operation === "remove" && attribute === "active") {
      active = false;
    } else if (operation === "replace" || operation === "add") {
      if (attribute === "active") {
        active = String(value).toLowerCase() === "true";
      } else if (!attribute && typeof value === "object" && value !== null && "active" in value) {
        active = String(value.active).toLowerCase() === "true";
      }
    }
  }
  return active;
}

async function updateDirectoryUser(
  req: NextRequest,
  orgId: string,
  userId: string,
  active?: boolean
) {
  let user = await findDirectoryUser(orgId, userId);
  if (!user && active === true) {
    user = await reactivateScimMembership(orgId, userId);
    // A concurrent SCIM request may already have consumed the deactivation.
    user ??= await findDirectoryUser(orgId, userId);
  }
  if (!user) return userNotFound();

  if (active === false) {
    const result = await removeScimMembership(orgId, userId);
    if (result !== "removed") return scimRemovalError(result);
  }

  return createScimResponse(toScimUser(user, orgId, getScimBaseUrl(req), active), 200);
}

/** Updates the active state of a user in the organization directory. */
export async function PATCH(req: NextRequest, { params }: RouteContext) {
  const { orgId, userId } = await params;
  const auth = await verifyScimToken(extractBearerToken(req), orgId);
  if (!auth.valid || !auth.org) {
    return createScimError(auth.statusCode || 401, auth.error || "Unauthorized");
  }
  if (!isValidUuid(userId)) return userNotFound();

  const body: unknown = await req.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return createScimError(400, "Invalid SCIM PATCH payload", "invalidValue");

  try {
    return await updateDirectoryUser(
      req,
      orgId,
      userId,
      patchedActiveState(parsed.data.Operations)
    );
  } catch {
    return createScimError(500, "Internal error updating SCIM user");
  }
}

/** Removes a user from the authenticated organization's directory. */
export async function DELETE(req: NextRequest, { params }: RouteContext) {
  const { orgId, userId } = await params;
  const auth = await verifyScimToken(extractBearerToken(req), orgId);
  if (!auth.valid || !auth.org) {
    return createScimError(auth.statusCode || 401, auth.error || "Unauthorized");
  }
  if (!isValidUuid(userId)) return userNotFound();

  try {
    const result = await removeScimMembership(orgId, userId);
    if (result !== "removed") return scimRemovalError(result);

    return new NextResponse(null, { status: 204 });
  } catch {
    return createScimError(500, "Internal error de-provisioning SCIM user");
  }
}

const replacementSchema = z.object({ active: z.boolean().optional() });

/** Replaces the active state of a user in the organization directory. */
export async function PUT(req: NextRequest, { params }: RouteContext) {
  const { orgId, userId } = await params;
  const auth = await verifyScimToken(extractBearerToken(req), orgId);
  if (!auth.valid || !auth.org) {
    return createScimError(auth.statusCode || 401, auth.error || "Unauthorized");
  }
  if (!isValidUuid(userId)) return userNotFound();

  const body: unknown = await req.json().catch(() => null);
  const parsed = replacementSchema.safeParse(body);
  if (!parsed.success) return createScimError(400, "Invalid SCIM PUT payload", "invalidValue");

  try {
    return await updateDirectoryUser(req, orgId, userId, parsed.data.active);
  } catch {
    return createScimError(500, "Internal error updating SCIM user");
  }
}
