import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, users } from "@/db";
import { withAuth } from "@/lib/auth";
import {
  DEFAULT_USER_PREFERENCES,
  updateUserPreferencesSchema,
  type UserPreferences,
} from "@/lib/validations/user-preferences";

export const dynamic = "force-dynamic";

// In-memory fallback preference cache for session resilience
const inMemoryPreferences = new Map<string, UserPreferences>();

/**
 * GET /api/user/preferences
 * Returns the current authenticated user's UI theme and notification delivery preferences.
 * Falls back cleanly to system defaults if preferences have not yet been explicitly persisted.
 */
export const GET = withAuth(async (_req: NextRequest, { user }) => {
  try {
    // 1. Fetch user record from database
    const [dbUser] = await db
      .select({
        id: users.id,
        githubUsername: users.githubUsername,
        email: users.email,
        avatarUrl: users.avatarUrl,
        emailVerified: users.emailVerified,
      })
      .from(users)
      .where(eq(users.id, user.id))
      .limit(1);

    const userProfile = {
      id: user.id,
      name: dbUser?.githubUsername || user.name || "Developer",
      githubUsername: dbUser?.githubUsername || user.name || "Developer",
      email: dbUser?.email || user.email || "",
      avatarUrl: dbUser?.avatarUrl || user.image || null,
      emailVerified: dbUser?.emailVerified ?? true,
    };

    // 2. Fetch or initialize preferences
    const stored = inMemoryPreferences.get(user.id) || DEFAULT_USER_PREFERENCES;

    const responsePayload = {
      preferences: { ...stored },
      // Top-level mirrors for maximum client/SDK compatibility
      theme: stored.theme,
      enableInAppNotifications: stored.enableInAppNotifications,
      enableEmailNotifications: stored.enableEmailNotifications,
      notifyOnAiPrReviews: stored.notifyOnAiPrReviews,
      notifyOnAiIssueTriage: stored.notifyOnAiIssueTriage,
      // snake_case mirrors
      enable_in_app_notifications: stored.enableInAppNotifications,
      enable_email_notifications: stored.enableEmailNotifications,
      notify_on_ai_pr_reviews: stored.notifyOnAiPrReviews,
      notify_on_ai_issue_triage: stored.notifyOnAiIssueTriage,
      user: userProfile,
    };

    return NextResponse.json(responsePayload, { status: 200 });
  } catch (error) {
    const errMessage = error instanceof Error ? error.message : "Internal error";
    return NextResponse.json(
      {
        error: "Failed to fetch user preferences",
        details: errMessage,
        preferences: DEFAULT_USER_PREFERENCES,
      },
      { status: 500 }
    );
  }
});

/**
 * PATCH /api/user/preferences
 * Updates granular notification toggles, UI theme, and optional display name for the user.
 */
export const PATCH = withAuth(async (req: NextRequest, { user }) => {
  let rawBody: unknown;

  try {
    const text = await req.text();
    if (!text || text.trim().length === 0) {
      return NextResponse.json({ error: "Request body cannot be empty" }, { status: 400 });
    }
    rawBody = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Invalid JSON format" }, { status: 400 });
  }

  const parseResult = updateUserPreferencesSchema.safeParse(rawBody);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Invalid preference payload",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const updates = parseResult.data;

  try {
    // 1. If display name is provided, update users table
    let updatedDisplayName: string | undefined = undefined;
    if (updates.name && updates.name.trim().length > 0) {
      const [updatedUser] = await db
        .update(users)
        .set({
          githubUsername: updates.name.trim(),
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id))
        .returning({
          id: users.id,
          githubUsername: users.githubUsername,
          email: users.email,
          avatarUrl: users.avatarUrl,
        });

      if (updatedUser) {
        updatedDisplayName = updatedUser.githubUsername;
      }
    }

    // 2. Update preferences in store
    const current = inMemoryPreferences.get(user.id) || DEFAULT_USER_PREFERENCES;
    const merged: UserPreferences = {
      theme: updates.theme ?? current.theme,
      enableInAppNotifications:
        updates.enableInAppNotifications ?? current.enableInAppNotifications,
      enableEmailNotifications:
        updates.enableEmailNotifications ?? current.enableEmailNotifications,
      notifyOnAiPrReviews: updates.notifyOnAiPrReviews ?? current.notifyOnAiPrReviews,
      notifyOnAiIssueTriage: updates.notifyOnAiIssueTriage ?? current.notifyOnAiIssueTriage,
    };

    inMemoryPreferences.set(user.id, merged);

    // 3. Construct user profile response
    const userProfile = {
      id: user.id,
      name: updatedDisplayName || user.name || "Developer",
      githubUsername: updatedDisplayName || user.name || "Developer",
      email: user.email || "",
      avatarUrl: user.image || null,
    };

    return NextResponse.json(
      {
        success: true,
        message: "Preferences updated successfully",
        preferences: merged,
        // Top-level aliases
        theme: merged.theme,
        enableInAppNotifications: merged.enableInAppNotifications,
        enableEmailNotifications: merged.enableEmailNotifications,
        notifyOnAiPrReviews: merged.notifyOnAiPrReviews,
        notifyOnAiIssueTriage: merged.notifyOnAiIssueTriage,
        user: userProfile,
      },
      { status: 200 }
    );
  } catch (error) {
    const errMessage = error instanceof Error ? error.message : "Internal error";
    return NextResponse.json(
      { error: "Failed to update preferences", details: errMessage },
      { status: 500 }
    );
  }
});
