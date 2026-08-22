import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, orgs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { updateOrgSchema } from "@/lib/validations/org";
import { hasRequiredRole } from "@/lib/rbac";
import { logAuditAction } from "@/lib/audit-logger";

export const dynamic = "force-dynamic";

/**
 * GET /api/orgs/[orgId]
 *
 * Retrieves organization details for any authenticated member.
 */
export const GET = withRole("viewer", async (_req: NextRequest, { orgId }) => {
  try {
    const [org] = await db
      .select({
        id: orgs.id,
        name: orgs.name,
        slug: orgs.slug,
        githubInstallationId: orgs.githubInstallationId,
        plan: orgs.plan,
        onboardingCompleted: orgs.onboardingCompleted,
        createdAt: orgs.createdAt,
        updatedAt: orgs.updatedAt,
      })
      .from(orgs)
      .where(eq(orgs.id, orgId))
      .limit(1);

    if (!org) {
      return NextResponse.json({ error: "Organization not found" }, { status: 404 });
    }

    return NextResponse.json(org, { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to retrieve organization",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});

/**
 * PATCH /api/orgs/[orgId]
 *
 * Updates organization properties such as onboarding completion or name.
 * Setting onboarding_completed is accessible to all members (viewer+).
 * Renaming the organization requires maintainer+ role.
 */
export const PATCH = withRole("viewer", async (req: NextRequest, { user, orgId, userRole }) => {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const parseResult = updateOrgSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { name, onboardingCompleted, onboarding_completed } = parseResult.data;

  // If attempting to rename org, enforce maintainer role
  if (name !== undefined && !hasRequiredRole(userRole, "maintainer")) {
    return NextResponse.json(
      { error: "Forbidden: Maintainer role required to rename organization" },
      { status: 403 }
    );
  }

  const targetOnboarding =
    onboardingCompleted !== undefined
      ? onboardingCompleted
      : onboarding_completed !== undefined
        ? onboarding_completed
        : undefined;

  const updateValues: Partial<typeof orgs.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (name !== undefined) {
    updateValues.name = name;
  }
  if (targetOnboarding !== undefined) {
    updateValues.onboardingCompleted = targetOnboarding;
  }

  try {
    const [updatedOrg] = await db
      .update(orgs)
      .set(updateValues)
      .where(eq(orgs.id, orgId))
      .returning({
        id: orgs.id,
        name: orgs.name,
        slug: orgs.slug,
        githubInstallationId: orgs.githubInstallationId,
        plan: orgs.plan,
        onboardingCompleted: orgs.onboardingCompleted,
        createdAt: orgs.createdAt,
        updatedAt: orgs.updatedAt,
      });

    if (!updatedOrg) {
      return NextResponse.json({ error: "Organization not found" }, { status: 404 });
    }

    if (targetOnboarding !== undefined) {
      await logAuditAction({
        orgId,
        actorId: user.id,
        action: "org.onboarding_completed",
        targetType: "org",
        targetId: orgId,
        metadata: {
          onboardingCompleted: targetOnboarding,
        },
      });
    }

    return NextResponse.json(updatedOrg, { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to update organization",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
