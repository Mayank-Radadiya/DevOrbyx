import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, orgInvites } from "@/db";
import { withRole } from "@/lib/api-middlewares";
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
 * - Prevents cross-organization invitation deletion.
 */
export const DELETE = withRole("maintainer", async (_req: NextRequest, { orgId, params }) => {
  const inviteId = await resolveTargetInviteId(params);
  if (!inviteId) {
    return NextResponse.json({ error: "Invalid invitation ID format" }, { status: 400 });
  }

  try {
    // Hard delete scoped to orgId for strict tenant isolation
    const [deletedInvite] = await db
      .delete(orgInvites)
      .where(and(eq(orgInvites.id, inviteId), eq(orgInvites.orgId, orgId)))
      .returning({ id: orgInvites.id });

    if (!deletedInvite) {
      return NextResponse.json(
        { error: "Invitation not found in this organization" },
        { status: 404 }
      );
    }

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
});
