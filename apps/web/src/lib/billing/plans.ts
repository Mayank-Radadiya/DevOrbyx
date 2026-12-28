/**
 * Plan Configuration & Quota Limits (Task 75).
 *
 * Defines static plan tier quotas for active repositories, monthly PR reviews,
 * and monthly Project Brain chat queries.
 */

export interface PlanLimits {
  readonly maxRepos: number;
  readonly maxPrReviews: number;
  readonly maxChatQueries: number;
}

export type PlanTier = "free" | "pro" | "enterprise";

export const PLAN_LIMITS: Record<string, PlanLimits> = {
  free: {
    maxRepos: 1,
    maxPrReviews: 10,
    maxChatQueries: 50,
  },
  pro: {
    maxRepos: 100,
    maxPrReviews: 500,
    maxChatQueries: 2000,
  },
  enterprise: {
    maxRepos: Number.POSITIVE_INFINITY,
    maxPrReviews: Number.POSITIVE_INFINITY,
    maxChatQueries: Number.POSITIVE_INFINITY,
  },
} as const;

/**
 * Resolves plan limits for a given organization plan name.
 * Defaults to 'free' tier if plan is null, undefined, or unrecognized.
 */
export function getPlanLimits(planName?: string | null): PlanLimits {
  if (!planName) {
    return PLAN_LIMITS.free;
  }
  const normalized = planName.toLowerCase().trim();
  return PLAN_LIMITS[normalized] || PLAN_LIMITS.free;
}

/**
 * Pricing tier display metadata & Stripe Price ID allowlist (Task 74).
 *
 * Single source of truth for the billing UI (plan cards) and the checkout API's
 * `price_id` allowlist validation. Free has no Stripe price; Pro offers both
 * billing intervals.
 */
// ponytail: placeholder Stripe Price IDs — swap for real IDs when the Stripe
// product catalog exists, or read from env if they diverge per environment.
export interface PlanPricing {
  readonly id: PlanTier;
  readonly name: string;
  readonly description: string;
  readonly selfServe: boolean;
  /** Display price in USD per month. null = free forever. */
  readonly monthlyPrice: number | null;
  readonly stripePriceIds: readonly string[];
  readonly features: readonly string[];
}

export const PLANS: readonly PlanPricing[] = [
  {
    id: "free",
    name: "Free",
    selfServe: true,
    description: "For individuals and small projects getting started.",
    monthlyPrice: null,
    stripePriceIds: [],
    features: [
      "1 active repository",
      "10 PR reviews / month",
      "50 chat queries / month",
      "Community support",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    selfServe: true,
    description: "For growing teams that need more capacity and deeper reviews.",
    monthlyPrice: 20,
    stripePriceIds: ["price_pro_monthly", "price_pro_yearly"],
    features: [
      "100 active repositories",
      "500 PR reviews / month",
      "2,000 chat queries / month",
      "Priority support",
      "Custom AI guardrails",
    ],
  },
  {
    id: "enterprise",
    name: "Enterprise",
    selfServe: false,
    description: "For organizations that need SSO, audit streaming, and dedicated support.",
    monthlyPrice: null,
    stripePriceIds: [],
    features: [
      "Unlimited repositories",
      "Unlimited PR reviews",
      "Unlimited chat queries",
      "SSO / SCIM directory sync",
      "Audit log streaming (SIEM)",
      "Dedicated support",
    ],
  },
];

/** Returns the canonical ID for a plan users can select through self-serve sign-in. */
export function getSelfServePlanId(value: string | null): PlanTier | undefined {
  return PLANS.find((plan) => plan.selfServe && plan.id === value)?.id;
}

/** Server-side guard: only known Stripe Price IDs may reach checkout.sessions.create. */
export function isKnownPriceId(priceId: string): boolean {
  return PLANS.some((plan) => plan.stripePriceIds.includes(priceId));
}
