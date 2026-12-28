import { NextResponse, type NextRequest } from "next/server";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, orgs, orgMemberships, orgUsage, users } from "@/db";
import { withAuth } from "@/lib/auth";
import { createOrgSchema } from "@/lib/validations/org";
import { invalidateUserMembershipsCache } from "@/lib/rbac";
import { getCurrentLegalVersion } from "@/lib/legal";

export const dynamic = "force-dynamic";

/**
 * POST /api/orgs
 * Creates a new organization in an atomic transaction and automatically assigns
 * the creating user as the 'owner'.
 */
export const POST = withAuth(async (req: NextRequest, { user }) => {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const parseResult = createOrgSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { name, slug } = parseResult.data;

  try {
    // Atomic transaction: create org + assign creator as owner + initialize org_usage
    const result = await db.transaction(async (tx) => {
      const [newOrg] = await tx
        .insert(orgs)
        .values({
          name,
          slug,
        })
        .returning();

      await tx.insert(orgMemberships).values({
        orgId: newOrg.id,
        userId: user.id,
        role: "owner",
      });

      await tx.insert(orgUsage).values({
        orgId: newOrg.id,
        activeRepos: 0,
        monthlyPrReviews: 0,
        monthlyChatQueries: 0,
        billingCycleStart: new Date(),
      });

      // Task 183: Record legal agreement acceptance on organization creation
      await tx
        .update(users)
        .set({
          tosAcceptedAt: sql`CURRENT_TIMESTAMP`,
          privacyAcceptedAt: sql`CURRENT_TIMESTAMP`,
          legalDocumentVersion: getCurrentLegalVersion(),
          updatedAt: sql`CURRENT_TIMESTAMP`,
        })
        .where(eq(users.id, user.id));

      return {
        ...newOrg,
        role: "owner" as const,
      };
    });

    // Refresh the creator's cached memberships so the new org appears instantly
    await invalidateUserMembershipsCache(user.id);

    return NextResponse.json(result, { status: 201 });
  } catch (error: unknown) {
    // Catch PostgreSQL unique constraint violation (code 23505)
    const err = error as { code?: string; message?: string };
    if (err.code === "23505" || err.message?.includes("unique") || err.message?.includes("slug")) {
      return NextResponse.json(
        { error: "An organization with this slug already exists" },
        { status: 409 }
      );
    }

    return NextResponse.json(
      { error: "Failed to create organization due to an internal error" },
      { status: 500 }
    );
  }
});

/**
 * GET /api/orgs
 * Lists all organizations the authenticated user belongs to, including their active role.
 */
export const GET = withAuth(async (_req: NextRequest, { user }) => {
  try {
    const userOrgs = await db
      .select({
        id: orgs.id,
        name: orgs.name,
        slug: orgs.slug,
        githubInstallationId: orgs.githubInstallationId,
        role: orgMemberships.role,
        createdAt: orgs.createdAt,
        updatedAt: orgs.updatedAt,
      })
      .from(orgMemberships)
      .innerJoin(orgs, eq(orgMemberships.orgId, orgs.id))
      .where(and(eq(orgMemberships.userId, user.id), isNull(orgs.deletedAt)));

    return NextResponse.json(userOrgs, { status: 200 });
  } catch {
    return NextResponse.json({ error: "Failed to retrieve organizations" }, { status: 500 });
  }
});
