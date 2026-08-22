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
    stripeClient = new Stripe(secretKey, {
      apiVersion: "2026-07-29.dahlia",
    });
  }
  return stripeClient;
}
