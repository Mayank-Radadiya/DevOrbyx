import { NextResponse, type NextRequest } from "next/server";
import { and, eq, gte } from "drizzle-orm";
import { z } from "zod";
import { db, notifications, userPreferences } from "@/db";
import { verifyInternalApiSecret } from "@/lib/internal-auth";
import { DEFAULT_USER_PREFERENCES } from "@/lib/notifications";

export const dynamic = "force-dynamic";

const internalNotificationSchema = z.object({
  user_id: z.string().uuid("user_id must be a valid UUID"),
  org_id: z.string().uuid("org_id must be a valid UUID").optional().nullable(),
  type: z.enum([
    "success",
    "info",
    "warning",
    "error",
    "approval_requested",
    "guardrail_alert",
    "remediation_complete",
    "pr_reviewed",
    "system",
  ]),
  category: z.enum(["pr_review", "issue_triage"]).optional(),
  title: z.string().trim().min(1).max(255),
  message: z.string().trim().optional().nullable(),
  action_url: z.string().trim().max(2048).optional().nullable(),
});

/**
 * POST /api/internal/notifications
 *
 * Internal API for trusted background services (Temporal workers) to trigger
 * in-app UI notifications for users.
 *
 * Security:
 * - Rigidly authenticated via X-Internal-Secret header (timing-safe compare).
 *
 * Deduplication:
 * - Skips insertion if an identical notification (same user_id, type, title)
 *   was created within the last 5 minutes to prevent workflow retry spam.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  // 1. Authenticate internal request
  if (!verifyInternalApiSecret(req)) {
    return NextResponse.json(
      { error: "Unauthorized: Missing or invalid X-Internal-Secret header" },
      { status: 401 }
    );
  }

  // 2. Parse and validate JSON payload
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Bad Request: Malformed JSON payload in request body" },
      { status: 400 }
    );
  }

  const parseResult = internalNotificationSchema.safeParse(rawBody);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Bad Request: Invalid payload structure",
        details: parseResult.error.format(),
      },
      { status: 400 }
    );
  }

  const { user_id, org_id, type, category, title, message, action_url } = parseResult.data;

  try {
    // 3. Basic spam throttling: skip if identical alert created in last 5 minutes
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    const [duplicate] = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, user_id),
          eq(notifications.type, type),
          eq(notifications.title, title),
          gte(notifications.createdAt, fiveMinutesAgo)
        )
      )
      .limit(1);

    if (duplicate) {
      return NextResponse.json(
        { success: true, deduplicated: true, notification_id: duplicate.id },
        { status: 200 }
      );
    }

    // 4. Respect the recipient's delivery preferences (Task 83).
    // Missing row -> safe defaults -> deliver. Skips still return 200 so the
    // Temporal worker treats them as success instead of retrying forever.
    const [prefs] = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, user_id))
      .limit(1);

    const preferences = prefs ?? DEFAULT_USER_PREFERENCES;

    if (category === "pr_review" && !preferences.notifyOnPrReview) {
      return NextResponse.json(
        { success: true, skipped: true, reason: "user_opted_out_of_pr_review" },
        { status: 200 }
      );
    }

    if (category === "issue_triage" && !preferences.notifyOnIssueTriage) {
      return NextResponse.json(
        { success: true, skipped: true, reason: "user_opted_out_of_issue_triage" },
        { status: 200 }
      );
    }

    // Global in-app kill switch drops non-critical inserts; error-severity
    // alerts count as critical and always deliver.
    if (!preferences.inAppNotifications && type !== "error") {
      return NextResponse.json(
        { success: true, skipped: true, reason: "user_opted_out_of_in_app" },
        { status: 200 }
      );
    }

    // 5. Persist the notification
    const [created] = await db
      .insert(notifications)
      .values({
        userId: user_id,
        orgId: org_id ?? null,
        type,
        title,
        message: message || null,
        actionUrl: action_url || null,
      })
      .returning({ id: notifications.id });

    return NextResponse.json(
      { success: true, deduplicated: false, notification_id: created.id },
      { status: 200 }
    );
  } catch (error: unknown) {
    const err = error as { message?: string };
    console.error("[Internal Notifications API] Failed to persist notification:", error);
    return NextResponse.json(
      {
        error: "Internal Server Error: Failed to create notification",
        message: err.message || String(error),
      },
      { status: 500 }
    );
  }
}
