import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, users } from "@/db";
import { withAuth } from "@/lib/auth";
import { updateUserProfileSchema } from "@/lib/validations/user-preferences";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/profile
 * Retrieves the current authenticated developer's profile information.
 */
export const GET = withAuth(async (_req: NextRequest, { user }) => {
  try {
    const [dbUser] = await db
      .select({
        id: users.id,
        githubUsername: users.githubUsername,
        email: users.email,
        avatarUrl: users.avatarUrl,
        emailVerified: users.emailVerified,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.id, user.id))
      .limit(1);

    if (!dbUser) {
      return NextResponse.json(
        {
          user: {
            id: user.id,
            name: user.name || "Developer",
            email: user.email || "",
            avatarUrl: user.image || null,
          },
        },
        { status: 200 }
      );
    }

    return NextResponse.json(
      {
        user: {
          id: dbUser.id,
          name: dbUser.githubUsername,
          githubUsername: dbUser.githubUsername,
          email: dbUser.email,
          avatarUrl: dbUser.avatarUrl,
          emailVerified: dbUser.emailVerified,
          createdAt: dbUser.createdAt,
        },
      },
      { status: 200 }
    );
  } catch (error) {
    const errMessage = error instanceof Error ? error.message : "Internal error";
    return NextResponse.json(
      { error: "Failed to fetch user profile", details: errMessage },
      { status: 500 }
    );
  }
});

/**
 * PATCH /api/user/profile
 * Updates the user's display name.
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

  const parseResult = updateUserProfileSchema.safeParse(rawBody);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { name } = parseResult.data;

  try {
    const [updatedUser] = await db
      .update(users)
      .set({
        githubUsername: name,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id))
      .returning({
        id: users.id,
        githubUsername: users.githubUsername,
        email: users.email,
        avatarUrl: users.avatarUrl,
      });

    return NextResponse.json(
      {
        success: true,
        message: "Profile updated successfully",
        user: {
          id: updatedUser?.id || user.id,
          name: updatedUser?.githubUsername || name,
          email: updatedUser?.email || user.email,
          avatarUrl: updatedUser?.avatarUrl || user.image,
        },
      },
      { status: 200 }
    );
  } catch (error) {
    const errMessage = error instanceof Error ? error.message : "Internal error";
    return NextResponse.json(
      { error: "Failed to update profile", details: errMessage },
      { status: 500 }
    );
  }
});
