import { eq, sql } from "drizzle-orm";
import { db, orgs, orgUsage, type OrgUsage } from "@/db";
import { getPlanLimits, type PlanLimits, PLAN_LIMITS } from "./plans";

export type UsageMetric = "pr_reviews" | "chat_queries";

export const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const BILLING_CYCLE_DAYS = 30;
export const BILLING_CYCLE_DURATION_MS = BILLING_CYCLE_DAYS * MS_PER_DAY;

/**
 * Custom error thrown when an organization exceeds its billing plan quota.
 */
export class UsageLimitExceededError extends Error {
  readonly orgId: string;
  readonly metric: UsageMetric | "active_repos";
  readonly limit: number;
  readonly currentUsage: number;
  readonly plan: string;

  constructor(
    message: string,
    options: {
      orgId: string;
      metric: UsageMetric | "active_repos";
      limit: number;
      currentUsage: number;
      plan: string;
    }
  ) {
    super(message);
    this.name = "UsageLimitExceededError";
    this.orgId = options.orgId;
    this.metric = options.metric;
    this.limit = options.limit;
    this.currentUsage = options.currentUsage;
    this.plan = options.plan;
  }
}

/**
 * Checks if the given billing cycle start timestamp has expired (> 30 days).
 */
export function isBillingCycleExpired(
  billingCycleStart: Date | string | number,
  now: Date = new Date()
): boolean {
  const startDate =
    billingCycleStart instanceof Date ? billingCycleStart : new Date(billingCycleStart);
  if (Number.isNaN(startDate.getTime())) {
    return true;
  }
  return now.getTime() - startDate.getTime() >= BILLING_CYCLE_DURATION_MS;
}

/**
 * Next reset instant: billing_cycle_start advanced in 30-day steps until it lies
 * in the future (mirrors isBillingCycleExpired rollover semantics). Used by the
 * billing settings page to display when monthly counters will reset.
 */
export function getNextBillingCycleReset(
  billingCycleStart: Date | string | number,
  now: Date = new Date()
): Date {
  let reset =
    billingCycleStart instanceof Date ? new Date(billingCycleStart) : new Date(billingCycleStart);
  if (Number.isNaN(reset.getTime())) {
    return now;
  }
  while (reset.getTime() <= now.getTime()) {
    reset = new Date(reset.getTime() + BILLING_CYCLE_DURATION_MS);
  }
  return reset;
}

export interface CheckUsageResult {
  usage: OrgUsage | null;
  plan: string;
  limits: PlanLimits;
  failedOpen?: boolean;
}

export interface CheckUsageOptions {
  /**
   * If true (default), unexpected database errors fail-open to avoid degrading core developer experience.
   */
  failOpen?: boolean;
}

/**
 * Transactionally verifies and increments an organization's resource usage for a specific metric.
 *
 * Concurrency & Atomicity:
 * Uses PostgreSQL row-level locking (SELECT ... FOR UPDATE) inside an atomic transaction
 * to prevent race conditions from concurrent chat queries or incoming webhooks.
 *
 * Automatic Monthly Rollover:
 * If the current time is > 30 days past `billing_cycle_start`, resets the monthly counters
 * (monthly_pr_reviews and monthly_chat_queries) to 0 and updates `billing_cycle_start` to now.
 *
 * @throws {UsageLimitExceededError} If the quota for the specified metric is reached or exceeded.
 */
export async function checkAndIncrementUsage(
  orgId: string,
  metric: UsageMetric,
  options: CheckUsageOptions = {}
): Promise<CheckUsageResult> {
  const { failOpen = true } = options;

  try {
    return await db.transaction(async (tx) => {
      // 1. Fetch organization to determine current billing plan
      const [org] = await tx
        .select({ id: orgs.id, plan: orgs.plan })
        .from(orgs)
        .where(eq(orgs.id, orgId))
        .limit(1);

      const activePlan = org?.plan || "free";
      const limits = getPlanLimits(activePlan);

      // 2. Lock and retrieve org_usage row with FOR UPDATE
      let [usage] = await tx.select().from(orgUsage).where(eq(orgUsage.orgId, orgId)).for("update");

      const now = new Date();

      // 3. Fallback: Initialize org_usage row if not found (legacy orgs / edge cases)
      if (!usage) {
        const [inserted] = await tx
          .insert(orgUsage)
          .values({
            orgId,
            activeRepos: 0,
            monthlyPrReviews: 0,
            monthlyChatQueries: 0,
            billingCycleStart: now,
          })
          .onConflictDoNothing()
          .returning();

        if (inserted) {
          usage = inserted;
        } else {
          // Row inserted concurrently, re-fetch with FOR UPDATE
          [usage] = await tx.select().from(orgUsage).where(eq(orgUsage.orgId, orgId)).for("update");
        }
      }

      // If still missing (should never happen), construct default memory record
      let currentPrReviews = usage?.monthlyPrReviews ?? 0;
      let currentChatQueries = usage?.monthlyChatQueries ?? 0;
      let cycleStart = usage?.billingCycleStart ?? now;

      // 4. Check for 30-day billing cycle rollover
      const hasExpired = isBillingCycleExpired(cycleStart, now);
      if (hasExpired) {
        currentPrReviews = 0;
        currentChatQueries = 0;
        cycleStart = now;
      }

      // 5. Look up limit for requested metric
      const limit = metric === "pr_reviews" ? limits.maxPrReviews : limits.maxChatQueries;
      const currentCount = metric === "pr_reviews" ? currentPrReviews : currentChatQueries;

      // 6. Enforce quota limit
      if (currentCount >= limit) {
        // If billing cycle had expired, persist the reset state before throwing
        if (hasExpired && usage) {
          await tx
            .update(orgUsage)
            .set({
              monthlyPrReviews: 0,
              monthlyChatQueries: 0,
              billingCycleStart: cycleStart,
            })
            .where(eq(orgUsage.orgId, orgId));
        }

        throw new UsageLimitExceededError(
          `Monthly ${metric === "pr_reviews" ? "PR review" : "chat query"} limit of ${limit} reached for ${activePlan} plan`,
          {
            orgId,
            metric,
            limit,
            currentUsage: currentCount,
            plan: activePlan,
          }
        );
      }

      // 7. Increment metric and save
      const nextPrReviews = metric === "pr_reviews" ? currentPrReviews + 1 : currentPrReviews;
      const nextChatQueries =
        metric === "chat_queries" ? currentChatQueries + 1 : currentChatQueries;

      const [updated] = await tx
        .update(orgUsage)
        .set({
          monthlyPrReviews: nextPrReviews,
          monthlyChatQueries: nextChatQueries,
          billingCycleStart: cycleStart,
        })
        .where(eq(orgUsage.orgId, orgId))
        .returning();

      return {
        usage: updated ?? usage,
        plan: activePlan,
        limits,
      };
    });
  } catch (error: unknown) {
    if (error instanceof UsageLimitExceededError) {
      throw error;
    }

    if (failOpen) {
      console.error(
        `[Usage Enforcement] Fail-open: Transient database error checking usage for org ${orgId}:`,
        error
      );
      return {
        usage: null,
        plan: "free",
        limits: PLAN_LIMITS.free,
        failedOpen: true,
      };
    }

    throw error;
  }
}

/**
 * Retrieves the current usage counters and plan limits for an organization.
 */
export async function getOrgUsage(orgId: string): Promise<CheckUsageResult> {
  try {
    const [org] = await db
      .select({ id: orgs.id, plan: orgs.plan })
      .from(orgs)
      .where(eq(orgs.id, orgId))
      .limit(1);

    const activePlan = org?.plan || "free";
    const limits = getPlanLimits(activePlan);

    let [usage] = await db.select().from(orgUsage).where(eq(orgUsage.orgId, orgId)).limit(1);

    if (!usage) {
      return {
        usage: null,
        plan: activePlan,
        limits,
      };
    }

    // If billing cycle is expired, return rolled-over counters
    const now = new Date();
    if (isBillingCycleExpired(usage.billingCycleStart, now)) {
      usage = {
        ...usage,
        monthlyPrReviews: 0,
        monthlyChatQueries: 0,
        billingCycleStart: now,
      };
    }

    return {
      usage,
      plan: activePlan,
      limits,
    };
  } catch (error: unknown) {
    console.error(`[Usage Enforcement] Failed to retrieve usage for org ${orgId}:`, error);
    return {
      usage: null,
      plan: "free",
      limits: PLAN_LIMITS.free,
      failedOpen: true,
    };
  }
}

/**
 * Synchronizes the active_repos count in org_usage with the actual count of active repos in the database.
 */
export async function syncActiveReposCount(orgId: string): Promise<number> {
  try {
    const [result] = await db
      .insert(orgUsage)
      .values({
        orgId,
        activeRepos: 1,
        monthlyPrReviews: 0,
        monthlyChatQueries: 0,
        billingCycleStart: new Date(),
      })
      .onConflictDoUpdate({
        target: orgUsage.orgId,
        set: {
          activeRepos: sql`(SELECT count(*)::int FROM repos WHERE org_id = ${orgId} AND is_active = true)`,
        },
      })
      .returning({ activeRepos: orgUsage.activeRepos });

    return result?.activeRepos ?? 0;
  } catch (error) {
    console.error(`[Usage Enforcement] Failed to sync active repos count for org ${orgId}:`, error);
    return 0;
  }
}

/**
 * Decrements the active_repos counter when a repository is deactivated.
 */
export async function decrementRepoUsage(orgId: string): Promise<void> {
  try {
    await db
      .update(orgUsage)
      .set({
        activeRepos: sql`GREATEST(0, (SELECT count(*)::int FROM repos WHERE org_id = ${orgId} AND is_active = true))`,
      })
      .where(eq(orgUsage.orgId, orgId));
  } catch (error) {
    console.error(`[Usage Enforcement] Failed to decrement repo usage for org ${orgId}:`, error);
  }
}
