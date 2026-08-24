import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db, orgMemberships, type OrgRole } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { isValidUuid, invalidateUserMembershipsCache } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const ORG_ROLES = ["owner", "maintainer", "contributor", "viewer"] as const;

/**
 * Zod validation schema for updating a member's role.
 */
const updateMemberRoleSchema = z.object({
  role: z.enum(ORG_ROLES),
});

/**
 * Helper to safely extract target userId from route context params.
 */
async function resolveTargetUserId(
  params?:
    | Promise<Record<string, string | string[] | undefined>>
    | Record<string, string | string[] | undefined>
): Promise<string | null> {
  if (!params) return null;
  const resolved = await Promise.resolve(params);
  const rawId = resolved?.userId || resolved?.id;
  const targetId = Array.isArray(rawId) ? rawId[0] : rawId;
  return targetId && isValidUuid(targetId) ? targetId : null;
}

/**
 * PATCH /api/orgs/[orgId]/members/[userId]
 * Protected with `withRole('maintainer')` (maintainers and owners).
 * Updates the assigned role of a member, preventing:
 * 1. Maintainers from assigning the owner role (escalation defense)
 * 2. Maintainers from modifying an existing owner
 * 3. Demoting the last owner of the organization
 */
export const PATCH = withRole(
  "maintainer",
  async (req: NextRequest, { user, orgId, userRole, params }) => {
    const targetUserId = await resolveTargetUserId(params);
    if (!targetUserId) {
      return NextResponse.json({ error: "Invalid target user ID format" }, { status: 400 });
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
    }

    const parseResult = updateMemberRoleSchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        {
          error: "Validation failed",
          details: parseResult.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const { role: newRole } = parseResult.data;

    try {
      // 1. Fetch current target membership with tenant isolation
      const [targetMembership] = await db
        .select({
          id: orgMemberships.id,
          role: orgMemberships.role,
          userId: orgMemberships.userId,
        })
        .from(orgMemberships)
        .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.userId, targetUserId)))
        .limit(1);

      if (!targetMembership) {
        return NextResponse.json(
          { error: "Member not found in this organization" },
          { status: 404 }
        );
      }

      // 2. Hierarchy defense: Maintainers cannot assign the owner role
      if (userRole === "maintainer" && newRole === "owner") {
        return NextResponse.json(
          { error: "Forbidden: Maintainers cannot assign the owner role" },
          { status: 403 }
        );
      }

      // 3. Hierarchy defense: Maintainers cannot modify organization owners
      if (userRole === "maintainer" && targetMembership.role === "owner") {
        return NextResponse.json(
          { error: "Forbidden: Maintainers cannot modify organization owners" },
          { status: 403 }
        );
      }

      // 4. Constraint Check: Prevent demoting the last owner
      if (targetMembership.role === "owner" && newRole !== "owner") {
        const owners = await db
          .select({ id: orgMemberships.id })
          .from(orgMemberships)
          .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.role, "owner")));

        if (owners.length <= 1) {
          return NextResponse.json(
            { error: "Cannot demote the last owner of the organization" },
            { status: 400 }
          );
        }
      }

      // 5. Update the member's role
      const [updatedMembership] = await db
        .update(orgMemberships)
        .set({
          role: newRole as OrgRole,
          updatedAt: new Date(),
        })
        .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.userId, targetUserId)))
        .returning();

      // 6. Record audit log
      await logAuditAction({
        orgId,
        actorId: user.id,
        action: "member.role_updated",
        targetType: "user",
        targetId: targetUserId,
        metadata: {
          previousRole: targetMembership.role,
          newRole,
        },
      });

      // 7. Invalidate the member's cached memberships so the role change
      // applies globally without waiting for the TTL (blocking: security-
      // critical — stale permission data must not be served)
      await invalidateUserMembershipsCache(targetUserId);

      return NextResponse.json(
        {
          id: updatedMembership.id,
          orgId: updatedMembership.orgId,
          userId: updatedMembership.userId,
          role: updatedMembership.role,
          updatedAt: updatedMembership.updatedAt,
        },
        { status: 200 }
      );
    } catch {
      return NextResponse.json(
        { error: "Failed to update member role due to an internal error" },
        { status: 500 }
      );
    }
  }
);

/**
 * DELETE /api/orgs/[orgId]/members/[userId]
 * Protected with `withRole('maintainer')` (maintainers and owners).
 * Removes a user from the organization, preventing removal of the last owner.
 */
export const DELETE = withRole(
  "maintainer",
  async (_req: NextRequest, { user, orgId, userRole, params }) => {
    const targetUserId = await resolveTargetUserId(params);
    if (!targetUserId) {
      return NextResponse.json({ error: "Invalid target user ID format" }, { status: 400 });
    }

    try {
      // 1. Fetch current target membership
      const [targetMembership] = await db
        .select({
          id: orgMemberships.id,
          role: orgMemberships.role,
          userId: orgMemberships.userId,
        })
        .from(orgMemberships)
        .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.userId, targetUserId)))
        .limit(1);

      if (!targetMembership) {
        return NextResponse.json(
          { error: "Member not found in this organization" },
          { status: 404 }
        );
      }

      // 2. Hierarchy defense: Maintainers cannot remove owners
      if (targetMembership.role === "owner") {
        if (userRole !== "owner") {
          return NextResponse.json(
            { error: "Forbidden: Maintainers cannot remove organization owners" },
            { status: 403 }
          );
        }

        // Last owner defense: Cannot remove the last remaining owner
        const owners = await db
          .select({ id: orgMemberships.id })
          .from(orgMemberships)
          .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.role, "owner")));

        if (owners.length <= 1) {
          return NextResponse.json(
            { error: "Cannot remove the last owner of the organization" },
            { status: 400 }
          );
        }
      }

      // 3. Hierarchy defense: Maintainers cannot remove other maintainers (unless self-removing)
      if (
        targetMembership.role === "maintainer" &&
        userRole === "maintainer" &&
        targetUserId !== user.id
      ) {
        return NextResponse.json(
          { error: "Forbidden: Maintainers cannot remove other maintainers" },
          { status: 403 }
        );
      }

      // 4. Delete the membership
      await db
        .delete(orgMemberships)
        .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.userId, targetUserId)));

      // 5. Record audit log
      await logAuditAction({
        orgId,
        actorId: user.id,
        action: "member.removed",
        targetType: "user",
        targetId: targetUserId,
        metadata: {
          previousRole: targetMembership.role,
        },
      });

      // 6. Invalidate the removed user's cached memberships so access is
      // revoked globally without waiting for the TTL (blocking: security-
      // critical — a kicked-out member must lose access immediately)
      await invalidateUserMembershipsCache(targetUserId);

      return NextResponse.json(
        {
          success: true,
          message: "Member removed successfully",
        },
        { status: 200 }
      );
    } catch {
      return NextResponse.json(
        { error: "Failed to remove member due to an internal error" },
        { status: 500 }
      );
    }
  }
);
