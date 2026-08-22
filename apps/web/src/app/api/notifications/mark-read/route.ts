import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, notifications } from "@/db";
import { withAuth } from "@/lib/auth";
import { isValidUuid } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const markReadSchema = z
  .object({
    notification_id: z.string().uuid().optional(),
    id: z.string().uuid().optional(),
    markAll: z.boolean().optional(),
  })
  .optional();

/**
 * PATCH /api/notifications/mark-read
 * Marks a specific notification or all notifications as read for the authenticated user.
 * Supports:
 * - { notification_id: "uuid" } or { id: "uuid" } -> marks single notification
 * - No body or { markAll: true } -> marks all user notifications as read
 */
export const PATCH = withAuth(async (req: NextRequest, { user }) => {
  let body: { notification_id?: string; id?: string; markAll?: boolean } | undefined;

  try {
    const text = await req.text();
    if (text && text.trim().length > 0) {
      body = JSON.parse(text);
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parseResult = markReadSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      { error: "Invalid request payload", details: parseResult.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const notificationId = parseResult.data?.notification_id || parseResult.data?.id;

  try {
    if (notificationId) {
      if (!isValidUuid(notificationId)) {
        return NextResponse.json({ error: "Invalid notification ID format" }, { status: 400 });
      }

      // Mark single notification as read (with user IDOR check)
      const [updated] = await db
        .update(notifications)
        .set({ isRead: true })
        .where(and(eq(notifications.id, notificationId), eq(notifications.userId, user.id)))
        .returning();

      if (!updated) {
        return NextResponse.json({ error: "Notification not found" }, { status: 404 });
      }

      return NextResponse.json(
        {
          success: true,
          notification: updated,
        },
        { status: 200 }
      );
    } else {
      // Mark all unread notifications as read for this user
      const updatedList = await db
        .update(notifications)
        .set({ isRead: true })
        .where(and(eq(notifications.userId, user.id), eq(notifications.isRead, false)))
        .returning();

      return NextResponse.json(
        {
          success: true,
          count: updatedList.length,
        },
        { status: 200 }
      );
    }
  } catch {
    return NextResponse.json(
      { error: "Failed to mark notification(s) as read due to an internal error" },
      { status: 500 }
    );
  }
});
