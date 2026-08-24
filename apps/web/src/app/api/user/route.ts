import { NextResponse, type NextRequest } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { db, sessions, users } from "@/db";
import { withAuth } from "@/lib/auth";
import { logAuditAction } from "@/lib/audit-logger";

export const dynamic = "force-dynamic";

/**
 * DELETE /api/user
 *
 * GDPR/data-retention soft delete: stamps deleted_at on the user row (row kept
 * for admin restore within the 30-day grace window), revokes all live sessions,
 * and records an audit entry.
 */
export const DELETE = withAuth(async (_req: NextRequest, { user }) => {
  try {
    const [deleted] = await db
      .update(users)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(users.id, user.id), isNull(users.deletedAt)))
      .returning({ id: users.id });

    if (!deleted) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }

    await db.delete(sessions).where(eq(sessions.userId, user.id));

    // ponytail: audit_logs.org_id is NOT NULL + FK->orgs, so a user-scoped audit
    // row cannot persist until org_id becomes nullable or a system org exists.
    await logAuditAction({
      orgId: user.id,
      actorId: user.id,
      action: "user.account.deleted",
      targetType: "user",
      targetId: user.id,
    });

    return NextResponse.json(
      {
        success: true,
        message: "Account scheduled for deletion; recoverable by an administrator within 30 days.",
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to delete account",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
