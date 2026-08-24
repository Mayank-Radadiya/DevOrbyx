import { NextResponse } from "next/server";
import { and, count, eq, isNull } from "drizzle-orm";
import { db, orgMemberships, orgs, users } from "@/db";
import { withAuth } from "@/lib/auth";
import { invalidateUserMembershipsCache } from "@/lib/rbac";
import { getStripeClient } from "@/lib/stripe";

export const dynamic = "force-dynamic";

/**
 * DELETE /api/user/account
 *
 * Permanently deletes the authenticated user account ("Right to be Forgotten" / GDPR Article 17).
 *
 * Security & Governance:
 * 1. Validates authenticated user session.
 * 2. Checks Organization Ownership: If the user is the sole owner of ANY organization,
 *    the deletion request MUST be rejected with HTTP 400 Bad Request.
 * 3. Active Subscription Handling: If the user is the billing contact for an active
 *    Stripe subscription, synchronously cancels the active subscription before deletion.
 * 4. Hard-deletes the user record in PostgreSQL (relying on ON DELETE CASCADE for tokens,
 *    sessions, preferences, chat history, notifications, and memberships).
 * 5. Clears the user's authentication cookies.
 */
export const DELETE = withAuth(async (_req, { user }) => {
  try {
    // 1. Query all organizations where the user is an owner
    const ownedMemberships = await db
      .select({
        orgId: orgMemberships.orgId,
        orgName: orgs.name,
        orgSlug: orgs.slug,
        stripeSubscriptionId: orgs.stripeSubscriptionId,
      })
      .from(orgMemberships)
      .innerJoin(orgs, eq(orgMemberships.orgId, orgs.id))
      .where(
        and(
          eq(orgMemberships.userId, user.id),
          eq(orgMemberships.role, "owner"),
          isNull(orgs.deletedAt)
        )
      );

    // 2. Check if the user is the sole owner of any organization
    for (const owned of ownedMemberships) {
      const [ownerCountRow] = await db
        .select({ count: count() })
        .from(orgMemberships)
        .where(and(eq(orgMemberships.orgId, owned.orgId), eq(orgMemberships.role, "owner")));

      const ownerCount = Number(ownerCountRow?.count ?? 0);
      if (ownerCount <= 1) {
        return NextResponse.json(
          {
            error: `Cannot delete account while being the sole owner of organization '${owned.orgName}'. Please transfer ownership or delete the organization first.`,
            code: "SOLE_OWNER_CONSTRAINT",
            orgId: owned.orgId,
            orgName: owned.orgName,
          },
          { status: 400 }
        );
      }
    }

    // 3. Active Subscription Handling: Cancel Stripe subscriptions if billing contact
    if (process.env.STRIPE_SECRET_KEY) {
      try {
        const stripe = getStripeClient();
        if (user.email) {
          const customers = await stripe.customers.list({
            email: user.email,
            limit: 10,
          });
          for (const customer of customers.data) {
            const activeSubs = await stripe.subscriptions.list({
              customer: customer.id,
              status: "active",
            });
            for (const sub of activeSubs.data) {
              await stripe.subscriptions.cancel(sub.id);
            }
          }
        }
      } catch (stripeErr: unknown) {
        const err = stripeErr as { message?: string };
        console.warn("[Account Deletion] Stripe subscription cleanup warning:", err?.message);
      }
    }

    // 4. Hard-delete user record (cascading foreign keys wipe child rows)
    await db.delete(users).where(eq(users.id, user.id));

    // Clear cached RBAC permissions
    await invalidateUserMembershipsCache(user.id);

    // 5. Construct response and wipe authentication cookies
    const response = NextResponse.json(
      {
        success: true,
        message: "Your account and all associated platform metadata have been permanently deleted.",
      },
      { status: 200 }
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
    console.error("[Account Deletion API] Failed to delete user account:", err);
    return NextResponse.json(
      {
        error: "Failed to delete account. Please contact support if the issue persists.",
        details: err?.message || "Internal server error",
      },
      { status: 500 }
    );
  }
});
