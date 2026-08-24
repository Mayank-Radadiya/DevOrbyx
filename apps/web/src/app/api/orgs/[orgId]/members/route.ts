import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { and, eq, or } from "drizzle-orm";
import { db, users, orgMemberships, type OrgRole } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { invalidateUserMembershipsCache } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const ORG_ROLES = ["owner", "maintainer", "contributor", "viewer"] as const;

/**
 * Zod validation schema for adding an organization member.
 * Supports identifier, githubUsername/github_username, or email.
 */
const addMemberSchema = z
  .object({
    identifier: z.string().trim().optional(),
    githubUsername: z.string().trim().optional(),
    github_username: z.string().trim().optional(),
    email: z.string().trim().optional(),
    role: z.enum(ORG_ROLES).default("contributor"),
  })

  .refine(
    (data) => Boolean(data.identifier || data.githubUsername || data.github_username || data.email),
    {
      message: "A GitHub username or email is required",
      path: ["identifier"],
    }
  );

/**
 * POST /api/orgs/[orgId]/members
 * Protected with `withRole('maintainer')` (maintainers and owners).
 * Adds a new user to the organization by their GitHub username or email.
 */
export const POST = withRole("maintainer", async (req: NextRequest, { user, orgId, userRole }) => {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const parseResult = addMemberSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { identifier, githubUsername, github_username, email, role } = parseResult.data;
  const targetIdentifier = identifier || githubUsername || github_username || email;

  if (!targetIdentifier) {
    return NextResponse.json({ error: "A GitHub username or email is required" }, { status: 400 });
  }

  // Escalation Defense: Maintainers cannot grant owner role
  if (userRole === "maintainer" && role === "owner") {
    return NextResponse.json(
      { error: "Forbidden: Maintainers cannot assign the owner role" },
      { status: 403 }
    );
  }

  try {
    // 1. Look up user by GitHub username or email
    const [targetUser] = await db
      .select({
        id: users.id,
        githubUsername: users.githubUsername,
        email: users.email,
        avatarUrl: users.avatarUrl,
      })
      .from(users)
      .where(or(eq(users.githubUsername, targetIdentifier), eq(users.email, targetIdentifier)))
      .limit(1);

    if (!targetUser) {
      return NextResponse.json(
        { error: "User not found. The user must sign in to DevOrbit with GitHub first" },
        { status: 404 }
      );
    }

    // 2. Check if user is already an active member of this org
    const [existingMembership] = await db
      .select({ id: orgMemberships.id })
      .from(orgMemberships)
      .where(and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.userId, targetUser.id)))
      .limit(1);

    if (existingMembership) {
      return NextResponse.json(
        { error: "User is already a member of this organization" },
        { status: 409 }
      );
    }

    // 3. Insert membership record
    const [newMembership] = await db
      .insert(orgMemberships)
      .values({
        orgId,
        userId: targetUser.id,
        role: role as OrgRole,
      })
      .returning();

    // 4. Record audit log
    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "member.added",
      targetType: "user",
      targetId: targetUser.id,
      metadata: {
        role: newMembership.role,
        email: targetUser.email,
        githubUsername: targetUser.githubUsername,
      },
    });

    // 5. Invalidate the added user's cached memberships so access applies
    // instantly (blocking: a failed invalidation fails the request)
    await invalidateUserMembershipsCache(targetUser.id);

    return NextResponse.json(
      {
        id: newMembership.id,
        orgId: newMembership.orgId,
        userId: newMembership.userId,
        role: newMembership.role,
        createdAt: newMembership.createdAt,
        user: targetUser,
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      { error: "Failed to add member due to an internal error" },
      { status: 500 }
    );
  }
});

/**
 * GET /api/orgs/[orgId]/members
 * Protected with `withRole('viewer')` (accessible to any org member).
 * Lists all active members of the organization.
 */
export const GET = withRole("viewer", async (_req: NextRequest, { orgId }) => {
  try {
    const members = await db
      .select({
        id: orgMemberships.id,
        orgId: orgMemberships.orgId,
        userId: orgMemberships.userId,
        role: orgMemberships.role,
        createdAt: orgMemberships.createdAt,
        updatedAt: orgMemberships.updatedAt,
        user: {
          id: users.id,
          githubUsername: users.githubUsername,
          email: users.email,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(orgMemberships)
      .innerJoin(users, eq(orgMemberships.userId, users.id))
      .where(eq(orgMemberships.orgId, orgId));

    return NextResponse.json(members, { status: 200 });
  } catch {
    return NextResponse.json({ error: "Failed to retrieve organization members" }, { status: 500 });
  }
});
