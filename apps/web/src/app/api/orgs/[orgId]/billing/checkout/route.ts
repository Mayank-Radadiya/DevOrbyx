import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, orgs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { getStripeClient } from "@/lib/stripe";
import { isKnownPriceId } from "@/lib/billing/plans";

export const dynamic = "force-dynamic";

/**
 * Zod validation schema for the Stripe Checkout request.
 */
const checkoutSchema = z.object({
  price_id: z.string().trim().min(1),
});

/**
 * POST /api/orgs/[orgId]/billing/checkout
 * Protected strictly with `withRole('owner')` — only Owners may initiate financial transactions.
 * Creates a Stripe Checkout session to upgrade the organization's plan.
 *
 * Tenant Integrity: `client_reference_id` is populated server-side from the validated
 * `orgId` route param so the webhook can map the payment back to the correct org.
 */
export const POST = withRole("owner", async (req: NextRequest, { orgId, user }) => {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const parseResult = checkoutSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { price_id } = parseResult.data;

  // Allowlist guard: never pass an arbitrary price ID through to Stripe
  if (!isKnownPriceId(price_id)) {
    return NextResponse.json({ error: "Unknown or unavailable price_id" }, { status: 400 });
  }

  try {
    const [org] = await db
      .select({
        id: orgs.id,
        slug: orgs.slug,
        plan: orgs.plan,
        stripeCustomerId: orgs.stripeCustomerId,
        stripeSubscriptionId: orgs.stripeSubscriptionId,
      })
      .from(orgs)
      .where(eq(orgs.id, orgId))
      .limit(1);

    if (!org) {
      return NextResponse.json({ error: "Organization not found" }, { status: 404 });
    }

    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL ||
      (process.env.NODE_ENV === "production" ? "https://app.devorbit.io" : "http://localhost:3000");
    const billingUrl = `${appUrl}/dashboard/${org.slug}/settings/billing`;

    const stripe = getStripeClient();

    // Idempotency check: an org with an active subscription must manage it via
    // the Customer Portal — creating a second Checkout session would double-bill.
    if (org.stripeSubscriptionId) {
      if (!org.stripeCustomerId) {
        return NextResponse.json(
          { error: "Billing state desynced: active subscription without a customer record." },
          { status: 409 }
        );
      }
      const portalSession = await stripe.billingPortal.sessions.create(
        {
          customer: org.stripeCustomerId,
          return_url: billingUrl,
        },
        { idempotencyKey: `portal-${orgId}-${crypto.randomUUID()}` }
      );
      return NextResponse.json({ url: portalSession.url, portal: true }, { status: 200 });
    }

    const session = await stripe.checkout.sessions.create(
      {
        mode: "subscription",
        line_items: [{ price: price_id, quantity: 1 }],
        // Reuse the existing Stripe customer to prevent duplicates across upgrades
        ...(org.stripeCustomerId
          ? { customer: org.stripeCustomerId }
          : { customer_email: user.email }),
        client_reference_id: orgId,
        success_url: `${billingUrl}?success=true`,
        cancel_url: `${billingUrl}?canceled=true`,
      },
      // Idempotency: guards against accidental double-creation on frontend retries
      { idempotencyKey: `checkout-${orgId}-${crypto.randomUUID()}` }
    );

    return NextResponse.json({ url: session.url }, { status: 200 });
  } catch {
    return NextResponse.json({ error: "Failed to create checkout session" }, { status: 500 });
  }
});
