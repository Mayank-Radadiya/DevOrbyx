import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, userPreferences } from "@/db";
import { DEFAULT_USER_PREFERENCES } from "@/lib/notifications";
import { withAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  emailNotifications: z.boolean().optional(),
  inAppNotifications: z.boolean().optional(),
  notifyOnPrReview: z.boolean().optional(),
  notifyOnIssueTriage: z.boolean().optional(),
  theme: z.enum(["light", "dark", "system"]).optional(),
});

/**
 * GET /api/user/preferences
 * Returns the authenticated user's notification preferences and theme.
 * Users without a stored row (newly signed-up) receive safe defaults instead of a 404.
 */
export const GET = withAuth(async (_req, { user }) => {
  try {
    const [prefs] = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, user.id))
      .limit(1);

    return NextResponse.json({ preferences: prefs ?? DEFAULT_USER_PREFERENCES }, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: "Failed to retrieve preferences due to an internal error" },
      { status: 500 }
    );
  }
});

/**
 * PATCH /api/user/preferences
 * Upserts partial preference updates for the authenticated user.
 * Strict user isolation: the target row is derived solely from session.user.id —
 * any userId in the payload is ignored.
 */
export const PATCH = withAuth(async (req: NextRequest, { user }) => {
  let body: unknown;
  try {
    const text = await req.text();
    if (text && text.trim().length > 0) {
      body = JSON.parse(text);
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parseResult = patchSchema.safeParse(body ?? {});
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Invalid request payload",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const updates = parseResult.data;

  try {
    const [saved] = await db
      .insert(userPreferences)
      .values({ userId: user.id, ...updates })
      .onConflictDoUpdate({
        target: userPreferences.userId,
        set: { ...updates, updatedAt: new Date() },
      })
      .returning();

    return NextResponse.json({ success: true, preferences: saved }, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: "Failed to update preferences due to an internal error" },
      { status: 500 }
    );
  }
});
