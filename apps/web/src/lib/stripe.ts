import Stripe from "stripe";

/**
 * Lazily-initialized Stripe client singleton for billing operations (Epic 8).
 * Uses the latest stable API version pinned by the installed SDK typings.
 */
let stripeClient: Stripe | null = null;

export function getStripeClient(): Stripe {
  if (!stripeClient) {
    const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
    if (!secretKey) {
      throw new Error(
        "Missing required environment variable: STRIPE_SECRET_KEY. Ensure Stripe billing is configured."
      );
    }
    const isProduction = process.env.NODE_ENV === "production";
    if (isProduction) {
      if (secretKey.startsWith("sk_test_")) {
        throw new Error(
          "Cannot use Stripe test-mode API key (sk_test_) in production! Stripe keys must start with sk_live_."
        );
      }
      if (!secretKey.startsWith("sk_live_")) {
        throw new Error(
          "Invalid Stripe production key format. Stripe secret keys must start with sk_live_ in production."
        );
      }
    }
    stripeClient = new Stripe(secretKey, {
      apiVersion: "2026-08-26.dahlia" as any,
    });
  }
  return stripeClient;
}
