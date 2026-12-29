import { NextResponse } from "next/server";
import { checkAccountDeletionOwnership } from "@/lib/account-deletion";
import { withAuth } from "@/lib/auth";
import { invalidateUserMembershipsCache } from "@/lib/rbac";
import { getStripeClient } from "@/lib/stripe";
import { startUserPurgeWorkflow } from "@/lib/temporal";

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
 * 3. Cancels active subscriptions only when the caller owns the organization and
 *    is the Stripe billing contact.
 * 4. Enqueues the account purge. The worker rechecks ownership before deleting
 *    the account and preserves organizations.
 * 5. Clears the user's authentication cookies.
 */
export const DELETE = withAuth(async (_req, { user }) => {
  try {
    const ownership = await checkAccountDeletionOwnership(user.id);
    if (ownership.rejection) return ownership.rejection;

    const ownedSubscriptionIds = new Set(
      ownership.ownedOrganizations.flatMap((org) =>
        org.stripeSubscriptionId ? [org.stripeSubscriptionId] : []
      )
    );

    // 3. Active Subscription Handling: Cancel Stripe subscriptions if billing contact
    if (process.env.STRIPE_SECRET_KEY && ownedSubscriptionIds.size > 0 && user.email) {
      try {
        const stripe = getStripeClient();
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
            if (ownedSubscriptionIds.has(sub.id)) {
              await stripe.subscriptions.cancel(sub.id);
            }
          }
        }
      } catch (stripeErr: unknown) {
        const err = stripeErr as { message?: string };
        console.warn("[Account Deletion] Stripe subscription cleanup warning:", err?.message);
      }
    }

    // 4. Enqueue full hard-purge (Task 147); workflow owns FK-safe ordering.
    const handle = await startUserPurgeWorkflow({ userId: user.id });

    // Clear cached RBAC permissions
    await invalidateUserMembershipsCache(user.id);

    // 5. Construct response and wipe authentication cookies
    const response = NextResponse.json(
      {
        success: true,
        workflowId: handle.workflowId,
        message:
          "Account deletion is processing. Your account and all associated data will be permanently deleted within 24 hours.",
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
    console.error("[Account Deletion API] Failed to delete user account:", error);
    return NextResponse.json(
      {
        error: "Failed to delete account. Please contact support if the issue persists.",
      },
      { status: 500 }
    );
  }
});
