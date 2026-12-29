import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { db, orgMemberships, orgs, type OrgRole } from "@/db";
import { createForbiddenResponse, withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import {
  getUserOrgRole,
  hasRequiredRole,
  invalidateUserMembershipsCache,
  isValidUuid,
} from "@/lib/rbac";
import { updateMemberRoleSchema } from "@/lib/validations/org";

export const dynamic = "force-dynamic";

function getTargetUserId(params?: Record<string, string | string[] | undefined>): string | null {
  const rawId = params?.userId || params?.id;
  const targetId = Array.isArray(rawId) ? rawId[0] : rawId;
  return isValidUuid(targetId) ? targetId : null;
}

async function mutateMember(
  orgId: string,
  actorId: string,
  targetUserId: string,
  newRole?: OrgRole
) {
  return db.transaction(
    async (tx) => {
      // Both mutation methods must take this same lock before reading roles or counting owners.
      const [org] = await tx
        .select({ id: orgs.id })
        .from(orgs)
        .where(and(eq(orgs.id, orgId), isNull(orgs.deletedAt)))
        .for("update");

      if (!org) {
        return NextResponse.json({ error: "Organization not found" }, { status: 404 });
      }

      const actorRole = await getUserOrgRole(actorId, orgId, tx);
      if (!actorRole || !hasRequiredRole(actorRole, "maintainer")) {
        return createForbiddenResponse();
      }

      const target = and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.userId, targetUserId));
      const [targetMembership] = await tx
        .select({ id: orgMemberships.id, role: orgMemberships.role, userId: orgMemberships.userId })
        .from(orgMemberships)
        .where(target)
        .limit(1);

      if (!targetMembership) {
        return NextResponse.json(
          { error: "Member not found in this organization" },
          { status: 404 }
        );
      }

      const previousRole = targetMembership.role;
      if (actorRole !== "owner") {
        if (newRole === "owner") {
          return createForbiddenResponse("Forbidden: Maintainers cannot assign the owner role");
        }
        if (previousRole === "owner") {
          const action = newRole ? "modify" : "remove";
          return createForbiddenResponse(
            `Forbidden: Maintainers cannot ${action} organization owners`
          );
        }
        if (!newRole && previousRole === "maintainer" && targetUserId !== actorId) {
          return createForbiddenResponse("Forbidden: Maintainers cannot remove other maintainers");
        }
      }

      if (previousRole === "owner" && newRole !== "owner") {
        const owners = await tx
          .select({ id: orgMemberships.id })
          .from(orgMemberships)
          .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.role, "owner")))
          .limit(2);

        if (owners.length < 2) {
          const action = newRole ? "demote" : "remove";
          return NextResponse.json(
            { error: `Cannot ${action} the last owner of the organization` },
            { status: 400 }
          );
        }
      }

      if (newRole) {
        const [updatedMembership] = await tx
          .update(orgMemberships)
          .set({ role: newRole, updatedAt: new Date() })
          .where(target)
          .returning({
            id: orgMemberships.id,
            orgId: orgMemberships.orgId,
            userId: orgMemberships.userId,
            role: orgMemberships.role,
            updatedAt: orgMemberships.updatedAt,
          });
        return { previousRole, updatedMembership };
      }

      await tx.delete(orgMemberships).where(target);
      return { previousRole };
    },
    { isolationLevel: "read committed" }
  );
}

/** Updates a member's role within the caller's role and the last-owner constraint. */
export const PATCH = withRole("maintainer", async (req, { user, orgId, params }) => {
  const targetUserId = getTargetUserId(params);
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
      { error: "Validation failed", details: parseResult.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const { role: newRole } = parseResult.data;
  try {
    const result = await mutateMember(orgId, user.id, targetUserId, newRole);
    if (result instanceof Response) return result;

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "member.role_updated",
      targetType: "user",
      targetId: targetUserId,
      metadata: { previousRole: result.previousRole, newRole },
    });
    await invalidateUserMembershipsCache(targetUserId);

    return NextResponse.json(result.updatedMembership, { status: 200 });
  } catch (error) {
    console.error("[orgs/members] role update failed", error);
    return NextResponse.json(
      { error: "Failed to update member role due to an internal error" },
      { status: 500 }
    );
  }
});

/** Removes a member subject to the caller's role and the last-owner constraint. */
export const DELETE = withRole("maintainer", async (_req, { user, orgId, params }) => {
  const targetUserId = getTargetUserId(params);
  if (!targetUserId) {
    return NextResponse.json({ error: "Invalid target user ID format" }, { status: 400 });
  }

  try {
    const result = await mutateMember(orgId, user.id, targetUserId);
    if (result instanceof Response) return result;

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "member.removed",
      targetType: "user",
      targetId: targetUserId,
      metadata: { previousRole: result.previousRole },
    });
    await invalidateUserMembershipsCache(targetUserId);

    return NextResponse.json({ success: true, message: "Member removed successfully" });
  } catch (error) {
    console.error("[orgs/members] removal failed", error);
    return NextResponse.json(
      { error: "Failed to remove member due to an internal error" },
      { status: 500 }
    );
  }
});
