import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, orgs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { getStripeClient } from "@/lib/stripe";

export const dynamic = "force-dynamic";

/**
 * POST /api/orgs/[orgId]/billing/portal
 * Protected strictly with `withRole('owner')` — only Owners may manage billing.
 * Creates a Stripe Customer Portal session for managing the subscription,
 * payment methods, and invoices.
 */
export const POST = withRole("owner", async (_req: NextRequest, { orgId }) => {
  try {
    const [org] = await db
      .select({
        id: orgs.id,
        slug: orgs.slug,
        plan: orgs.plan,
        stripeCustomerId: orgs.stripeCustomerId,
      })
      .from(orgs)
      .where(eq(orgs.id, orgId))
      .limit(1);

    if (!org) {
      return NextResponse.json({ error: "Organization not found" }, { status: 404 });
    }

    // No Stripe customer means no billing history — portal cannot be opened.
    // A paid plan row without a customer id is a desynced state: surface it
    // explicitly instead of crashing the Stripe SDK with an empty customer.
    if (!org.stripeCustomerId) {
      if (org.plan && org.plan !== "free") {
        return NextResponse.json(
          { error: "Billing state desynced: paid plan without a customer record." },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { error: "No billing account found. Upgrade to a paid plan first." },
        { status: 400 }
      );
    }

    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL ||
      (process.env.NODE_ENV === "production" ? "https://app.devorbit.io" : "http://localhost:3000");
    const stripe = getStripeClient();

    const session = await stripe.billingPortal.sessions.create(
      {
        customer: org.stripeCustomerId,
        return_url: `${appUrl}/dashboard/${org.slug}/settings/billing`,
      },
      { idempotencyKey: `portal-${orgId}-${crypto.randomUUID()}` }
    );

    return NextResponse.json({ url: session.url }, { status: 200 });
  } catch {
    return NextResponse.json({ error: "Failed to create billing portal session" }, { status: 500 });
  }
});
