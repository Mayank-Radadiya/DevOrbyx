import { NextResponse, type NextRequest } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { db, sessions, users } from "@/db";
import { checkAccountDeletionOwnership } from "@/lib/account-deletion";
import { withAuth } from "@/lib/auth";
import { logAuditAction } from "@/lib/audit-logger";
import { startUserPurgeWorkflow } from "@/lib/temporal";

export const dynamic = "force-dynamic";

/**
 * DELETE /api/user
 *
 * GDPR/data-retention delete: stamps deleted_at on the user row (row kept
 * for admin restore within the 30-day grace window), revokes all live sessions,
 * records an audit entry, and enqueues the UserPurgeWorkflow for full
 * hard-purge within 24h. If purge enqueue fails the soft-delete stands and
 * the retention sweep hard-deletes the account after grace (purgeEnqueued: false).
 */
export const DELETE = withAuth(async (_req: NextRequest, { user }) => {
  try {
    const ownership = await checkAccountDeletionOwnership(user.id);
    if (ownership.rejection) return ownership.rejection;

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

    let purgeEnqueued = true;
    let workflowId: string | null = null;
    try {
      const handle = await startUserPurgeWorkflow({ userId: user.id });
      workflowId = handle.workflowId;
    } catch (error: unknown) {
      purgeEnqueued = false;
      console.error("[User Delete API] Failed to enqueue user purge workflow:", error);
    }

    return NextResponse.json(
      {
        success: true,
        message: "Account scheduled for deletion; recoverable by an administrator within 30 days.",
        purgeEnqueued,
        workflowId,
      },
      { status: 202 }
    );
  } catch (error: unknown) {
    console.error("[User Delete API] Failed to delete account:", error);
    return NextResponse.json(
      {
        error: "Failed to delete account",
      },
      { status: 500 }
    );
  }
});
