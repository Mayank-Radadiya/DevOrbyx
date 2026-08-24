import { NextResponse, type NextRequest } from "next/server";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db, notifications } from "@/db";
import { withAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  unreadOnly: z
    .enum(["true", "false", "1", "0"])
    .optional()
    .transform((val) => val === "true" || val === "1"),
  limit: z
    .string()
    .optional()
    .transform((val) => (val ? parseInt(val, 10) : 20))
    .pipe(z.number().min(1).max(100)),
  page: z
    .string()
    .optional()
    .transform((val) => (val ? parseInt(val, 10) : 1))
    .pipe(z.number().min(1)),
  orgId: z.string().uuid().optional(),
});

/**
 * GET /api/notifications
 * Lists the authenticated user's in-app notification inbox.
 * Supports filtering unread alerts and offset pagination.
 */
export const GET = withAuth(async (req: NextRequest, { user }) => {
  const { searchParams } = new URL(req.url);

  const rawParams = {
    unreadOnly: searchParams.get("unreadOnly") ?? undefined,
    limit: searchParams.get("limit") ?? undefined,
    page: searchParams.get("page") ?? undefined,
    orgId: searchParams.get("orgId") ?? undefined,
  };

  const parseResult = querySchema.safeParse(rawParams);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Invalid query parameters",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { unreadOnly, limit, page, orgId } = parseResult.data;
  const offset = (page - 1) * limit;

  try {
    // Construct dynamic filter conditions strictly scoped to authenticated user
    const conditions = [eq(notifications.userId, user.id)];

    if (unreadOnly) {
      conditions.push(eq(notifications.isRead, false));
    }

    if (orgId) {
      conditions.push(eq(notifications.orgId, orgId));
    }

    const whereClause = and(...conditions);

    // 1. Fetch paginated notifications
    const items = await db
      .select({
        id: notifications.id,
        userId: notifications.userId,
        orgId: notifications.orgId,
        type: notifications.type,
        title: notifications.title,
        message: notifications.message,
        actionUrl: notifications.actionUrl,
        isRead: notifications.isRead,
        relatedRunId: notifications.relatedRunId,
        createdAt: notifications.createdAt,
      })
      .from(notifications)
      .where(whereClause)
      .orderBy(desc(notifications.createdAt))
      .limit(limit)
      .offset(offset);

    // 2. Fetch unread count for badge indicator
    const unreadResult = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.userId, user.id), eq(notifications.isRead, false)));

    const unreadCount = Number(unreadResult[0]?.count ?? 0);

    return NextResponse.json(
      {
        notifications: items,
        unreadCount,
        pagination: {
          page,
          limit,
          hasMore: items.length === limit,
        },
      },
      { status: 200 }
    );
  } catch {
    return NextResponse.json(
      { error: "Failed to retrieve notifications due to an internal error" },
      { status: 500 }
    );
  }
});

const patchSchema = z
  .object({
    ids: z.array(z.string().uuid()).optional(),
    notification_id: z.string().uuid().optional(),
    id: z.string().uuid().optional(),
    markAll: z.boolean().optional(),
    mark_all: z.boolean().optional(),
  })
  .optional();

/**
 * PATCH /api/notifications
 * Marks specific notification(s) or all notifications as read for the authenticated user.
 */
export const PATCH = withAuth(async (req: NextRequest, { user }) => {
  let body:
    | {
        ids?: string[];
        notification_id?: string;
        id?: string;
        markAll?: boolean;
        mark_all?: boolean;
      }
    | undefined;

  try {
    const text = await req.text();
    if (text && text.trim().length > 0) {
      body = JSON.parse(text);
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parseResult = patchSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      { error: "Invalid request payload", details: parseResult.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const ids = parseResult.data?.ids;
  const notificationId = parseResult.data?.notification_id || parseResult.data?.id;

  try {
    // 1. Batch mark specific IDs
    if (ids && ids.length > 0) {
      const updatedList = await db
        .update(notifications)
        .set({ isRead: true })
        .where(and(inArray(notifications.id, ids), eq(notifications.userId, user.id)))
        .returning();

      return NextResponse.json(
        {
          success: true,
          count: updatedList.length,
          notifications: updatedList,
        },
        { status: 200 }
      );
    }

    // 2. Mark single specific notification
    if (notificationId) {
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
    }

    // 3. Mark all unread notifications for authenticated user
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
  } catch {
    return NextResponse.json(
      { error: "Failed to update notification(s) due to an internal error" },
      { status: 500 }
    );
  }
});
