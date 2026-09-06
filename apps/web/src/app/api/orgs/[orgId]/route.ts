import { NextResponse, type NextRequest } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { db, orgs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { updateOrgSchema } from "@/lib/validations/org";
import { hasRequiredRole } from "@/lib/rbac";
import { logAuditAction } from "@/lib/audit-logger";
import { getStripeClient } from "@/lib/stripe";
import { startOrgPurgeWorkflow } from "@/lib/temporal";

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

/**
 * DELETE /api/orgs/[orgId]
 *
 * GDPR/data-retention delete (owner only): instantly cancels any live
 * Stripe subscription first (billing must never outlive deletion), stamps
 * deleted_at, then enqueues the OrgPurgeWorkflow for full hard-purge
 * (Vault keys, Postgres rows, embeddings, clone dirs) within 24h.
 * On Stripe failure the org is left untouched so the caller can retry.
 * If purge enqueue fails the soft-delete stands and the retention sweep
 * hard-deletes the org after the grace window (purgeEnqueued: false).
 */
export const DELETE = withRole("owner", async (_req: NextRequest, { user, orgId }) => {
  try {
    const [org] = await db
      .select({
        stripeSubscriptionId: orgs.stripeSubscriptionId,
        stripeCustomerId: orgs.stripeCustomerId,
        deletedAt: orgs.deletedAt,
      })
      .from(orgs)
      .where(eq(orgs.id, orgId))
      .limit(1);

    if (!org) {
      return NextResponse.json({ error: "Organization not found" }, { status: 404 });
    }

    if (org.deletedAt) {
      return NextResponse.json(
        { error: "Organization already scheduled for deletion" },
        { status: 409 }
      );
    }

    if (org.stripeSubscriptionId) {
      try {
        await getStripeClient().subscriptions.cancel(org.stripeSubscriptionId);
      } catch (error: unknown) {
        const err = error as { message?: string };
        return NextResponse.json(
          {
            error:
              "Failed to cancel Stripe subscription. Organization deletion aborted; please retry.",
            details: err?.message || "Stripe API error",
          },
          { status: 502 }
        );
      }
    } else if (org.stripeCustomerId) {
      try {
        const stripe = getStripeClient() as {
          subscriptions?: {
            cancel: (id: string) => Promise<unknown>;
            list?: (params: {
              customer: string;
              status?: string;
            }) => Promise<{ data?: Array<{ id: string }> }>;
          };
        };
        if (typeof stripe.subscriptions?.list === "function") {
          const subs = await stripe.subscriptions.list({
            customer: org.stripeCustomerId,
            status: "active",
          });
          for (const sub of subs.data || []) {
            await stripe.subscriptions.cancel(sub.id);
          }
        }
      } catch (error: unknown) {
        console.warn("[Org Delete API] Stripe customer subscriptions check warning:", error);
      }
    }

    await db
      .update(orgs)
      .set({
        deletedAt: new Date(),
        plan: "free",
        stripeSubscriptionId: null,
        updatedAt: new Date(),
      })
      .where(and(eq(orgs.id, orgId), isNull(orgs.deletedAt)));

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "org.deleted",
      targetType: "org",
      targetId: orgId,
    });

    let purgeEnqueued = true;
    let workflowId: string | null = null;
    try {
      const handle = await startOrgPurgeWorkflow({ orgId });
      workflowId = handle.workflowId;
    } catch (error: unknown) {
      purgeEnqueued = false;
      console.error("[Org Delete API] Failed to enqueue org purge workflow:", error);
    }

    const response = NextResponse.json(
      {
        success: true,
        graceDays: 30,
        purgeEnqueued,
        workflowId,
        redirectTo: "/onboarding",
      },
      { status: 202 }
    );

    response.cookies.set("better-auth.session_token", "", {
      path: "/",
      maxAge: 0,
      expires: new Date(0),
    });

    response.cookies.set("__Secure-better-auth.session_token", "", {
      path: "/",
      maxAge: 0,
      expires: new Date(0),
    });

    return response;
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to delete organization",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
