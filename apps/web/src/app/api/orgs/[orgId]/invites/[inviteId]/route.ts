import { NextResponse, type NextRequest } from "next/server";
import { and, eq, ne } from "drizzle-orm";
import { db, orgInvites } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { isValidUuid } from "@/lib/rbac";

export const dynamic = "force-dynamic";

/**
 * Helper to safely extract and validate target inviteId from route parameters.
 */
async function resolveTargetInviteId(
  params?:
    | Promise<Record<string, string | string[] | undefined>>
    | Record<string, string | string[] | undefined>
): Promise<string | null> {
  if (!params) return null;
  const resolved = await Promise.resolve(params);
  const rawId = resolved?.inviteId || resolved?.id;
  const targetId = Array.isArray(rawId) ? rawId[0] : rawId;
  return targetId && isValidUuid(targetId) ? targetId : null;
}

/**
 * DELETE /api/orgs/[orgId]/invites/[inviteId]
 * Protected with `withRole('maintainer')` (accessible to maintainers and owners).
 *
 * Revokes/removes a pending invitation:
 * - Strictly scoped by both `id == inviteId` AND `org_id == orgId` for tenant isolation.
 * - Only owners can revoke owner invitations.
 */
export const DELETE = withRole(
  "maintainer",
  async (_req: NextRequest, { user, orgId, userRole, params }) => {
    const inviteId = await resolveTargetInviteId(params);
    if (!inviteId) {
      return NextResponse.json({ error: "Invalid invitation ID format" }, { status: 400 });
    }

    try {
      // Hard delete scoped to orgId for strict tenant isolation
      const [deletedInvite] = await db
        .delete(orgInvites)
        .where(
          and(
            eq(orgInvites.id, inviteId),
            eq(orgInvites.orgId, orgId),
            userRole === "owner" ? undefined : ne(orgInvites.role, "owner")
          )
        )
        .returning({ id: orgInvites.id, email: orgInvites.email, role: orgInvites.role });

      if (!deletedInvite) {
        return NextResponse.json(
          { error: "Invitation not found in this organization" },
          { status: 404 }
        );
      }

      // Record audit log
      await logAuditAction({
        orgId,
        actorId: user.id,
        action: "member.invite_revoked",
        targetType: "invite",
        targetId: inviteId,
        metadata: { email: deletedInvite.email, role: deletedInvite.role },
      });

      return NextResponse.json(
        {
          success: true,
          message: "Invitation revoked successfully",
        },
        { status: 200 }
      );
    } catch {
      return NextResponse.json(
        { error: "Failed to revoke invitation due to an internal error" },
        { status: 500 }
      );
    }
  }
);
