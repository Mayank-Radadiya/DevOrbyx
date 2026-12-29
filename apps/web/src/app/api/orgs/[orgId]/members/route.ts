import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, users, orgMemberships } from "@/db";
import { withRole } from "@/lib/api-middlewares";

export const dynamic = "force-dynamic";

/** Direct member creation has been retired. Membership starts with an email invitation. */
export const POST = withRole("maintainer", (_req, { orgId }) =>
  NextResponse.json(
    {
      error: `Direct member addition is no longer supported. Send an email invite via POST /api/orgs/${orgId}/invites.`,
    },
    { status: 410 }
  )
);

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
