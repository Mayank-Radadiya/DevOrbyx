import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, orgs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";

export const dynamic = "force-dynamic";

/**
 * PATCH /api/orgs/[orgId]/onboarding
 *
 * Idempotently marks the organization's onboarding as completed.
 * Accessible to any authenticated organization member.
 */
export const PATCH = withRole("viewer", async (_req: NextRequest, { user, orgId }) => {
  try {
    const [updatedOrg] = await db
      .update(orgs)
      .set({
        onboardingCompleted: true,
        updatedAt: new Date(),
      })
      .where(eq(orgs.id, orgId))
      .returning({
        id: orgs.id,
        name: orgs.name,
        slug: orgs.slug,
        onboardingCompleted: orgs.onboardingCompleted,
      });

    if (!updatedOrg) {
      return NextResponse.json({ error: "Organization not found" }, { status: 404 });
    }

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "org.onboarding_completed",
      targetType: "org",
      targetId: orgId,
      metadata: {
        onboardingCompleted: true,
      },
    });

    return NextResponse.json(
      {
        success: true,
        onboardingCompleted: true,
        org: updatedOrg,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to update onboarding status",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
