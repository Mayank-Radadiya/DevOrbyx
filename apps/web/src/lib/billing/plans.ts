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
