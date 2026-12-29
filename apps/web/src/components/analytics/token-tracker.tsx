import { and, eq, gte, sql } from "drizzle-orm";
import { readDb, orgs, repos, runs, type OrgRole } from "@/db";
import { budgetForPlan } from "@/lib/litellm-admin";
import { isValidUuid } from "@/lib/rbac";
import { TokenTrackerView } from "./token-tracker-view";

export { calculateTokenBudget, TokenTrackerView } from "./token-tracker-view";
export type { TokenBudgetResult, TokenTrackerStatus, TokenTrackerViewProps } from "./token-tracker-view";

/**
 * Returns UTC start of the current calendar month for billing cycle aggregation.
 */
export function getCurrentBillingCycleStart(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
}

/**
 * Aggregates monthly LLM spend from the runs table for an active organization.
 */
export async function getOrgMonthlySpend(orgId: string, cycleStart?: Date): Promise<number> {
  if (!isValidUuid(orgId)) {
    return 0;
  }

  const start = cycleStart ?? getCurrentBillingCycleStart();

  // Support totalCost or cost_usd column naming across migrations
  const costCol =
    "cost_usd" in runs
      ? (runs as unknown as Record<string, unknown>).cost_usd
      : "costUsd" in runs
        ? (runs as unknown as Record<string, unknown>).costUsd
        : runs.totalCost;

  const [row] = await readDb
    .select({
      totalSpend: sql<string>`COALESCE(SUM(${costCol as typeof runs.totalCost}), 0)::text`,
    })
    .from(runs)
    .innerJoin(repos, eq(runs.repoId, repos.id))
    .where(
      and(eq(repos.orgId, orgId), gte(runs.createdAt, start), eq(runs.isByokExecution, false))
    );

  return Number(row?.totalSpend ?? 0) || 0;
}

/**
 * Fetches organization plan tier and maps to max_budget USD amount.
 */
export async function getOrgBudget(orgId: string, planOverride?: string | null): Promise<number> {
  if (planOverride !== undefined && planOverride !== null) {
    return budgetForPlan(planOverride);
  }
  if (!isValidUuid(orgId)) {
    return 0;
  }
  const [org] = await readDb
    .select({ plan: orgs.plan })
    .from(orgs)
    .where(eq(orgs.id, orgId))
    .limit(1);

  return budgetForPlan(org?.plan);
}

export interface TokenTrackerProps {
  orgId?: string;
  userRole?: OrgRole | string | null;
  currentSpend?: number;
  maxBudget?: number;
  plan?: string | null;
  cycleStart?: Date;
  className?: string;
  title?: string;
}

/**
 * Loads spend and budget data for an organization server-side.
 */
export async function loadOrgTokenTrackerData(
  orgId: string,
  cycleStart?: Date
): Promise<{ currentSpend: number; maxBudget: number }> {
  const [currentSpend, maxBudget] = await Promise.all([
    getOrgMonthlySpend(orgId, cycleStart),
    getOrgBudget(orgId),
  ]);
  return { currentSpend, maxBudget };
}

/**
 * Dedicated component surfacing real-time organization token tracking.
 * Strictly restricted to users with the 'owner' role.
 */
export function TokenTracker({
  userRole,
  currentSpend: spendProp = 0,
  maxBudget: budgetProp,
  plan: planProp,
  className,
  title,
}: TokenTrackerProps) {
  // 1. Role verification: strictly restricted to owners
  if (userRole !== undefined && userRole !== null && userRole !== "owner") {
    return null;
  }

  // 2. Resolve max budget
  let maxBudget = budgetProp;
  if (maxBudget === undefined) {
    if (planProp !== undefined) {
      maxBudget = budgetForPlan(planProp);
    }
  }
  maxBudget = maxBudget ?? 0;

  return (
    <TokenTrackerView
      currentSpend={spendProp}
      maxBudget={maxBudget}
      className={className}
      title={title}
    />
  );
}
