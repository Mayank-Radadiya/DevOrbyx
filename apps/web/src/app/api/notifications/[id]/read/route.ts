import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, notifications } from "@/db";
import { withAuth } from "@/lib/auth";
import { isValidUuid } from "@/lib/rbac";

export const dynamic = "force-dynamic";

/**
 * PATCH /api/notifications/[id]/read
 * Marks a specific notification as read.
 * Enforces strict IDOR protection by checking `notifications.userId == user.id`.
 */
export const PATCH = withAuth(async (_req: NextRequest, { user, params }) => {
  const resolvedParams = await Promise.resolve(params);
  const rawId = resolvedParams?.id;
  const notificationId = Array.isArray(rawId) ? rawId[0] : rawId;

  if (!notificationId || !isValidUuid(notificationId)) {
    return NextResponse.json({ error: "Invalid notification ID format" }, { status: 400 });
  }

  try {
    const [updatedNotification] = await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, notificationId), eq(notifications.userId, user.id)))
      .returning();

    if (!updatedNotification) {
      return NextResponse.json({ error: "Notification not found" }, { status: 404 });
    }

    return NextResponse.json(
      {
        success: true,
        notification: updatedNotification,
      },
      { status: 200 }
    );
  } catch {
    return NextResponse.json(
      { error: "Failed to update notification due to an internal error" },
      { status: 500 }
    );
  }
});
