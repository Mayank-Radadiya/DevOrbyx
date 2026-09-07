import { and, eq, gte, sql } from "drizzle-orm";
import { Coins, AlertTriangle } from "lucide-react";
import { readDb, orgs, repos, runs, type OrgRole } from "@/db";
import { budgetForPlan } from "@/lib/litellm-admin";
import { isValidUuid } from "@/lib/rbac";
import { cn } from "@/lib/utils";

export type TokenTrackerStatus = "normal" | "warning" | "danger" | "unlimited";

export interface TokenBudgetResult {
  currentSpend: number;
  maxBudget: number;
  percentage: number;
  clampedPercentage: number;
  status: TokenTrackerStatus;
  isExceeded: boolean;
  isUnlimited: boolean;
  formattedSpend: string;
  formattedBudget: string;
}

/**
 * Pure calculation logic for LLM token budget exhaustion.
 * Exported for isolated unit and boundary testing.
 */
export function calculateTokenBudget(currentSpend: number, maxBudget: number): TokenBudgetResult {
  const spend = Number.isFinite(currentSpend) && currentSpend > 0 ? currentSpend : 0;
  const budget = Number.isFinite(maxBudget) && maxBudget > 0 ? maxBudget : 0;

  // Free Tier Zero Limits / Unrestricted budget
  if (budget <= 0) {
    return {
      currentSpend: spend,
      maxBudget: 0,
      percentage: 0,
      clampedPercentage: 0,
      status: "unlimited",
      isExceeded: false,
      isUnlimited: true,
      formattedSpend: `$${spend.toFixed(2)}`,
      formattedBudget: "Unlimited",
    };
  }

  // Exact percentage calculation rounded to 2 decimal places
  const rawPercentage = (spend / budget) * 100;
  const percentage = Math.round(rawPercentage * 100) / 100;
  // Progress bar cannot exceed 100%
  const clampedPercentage = Math.min(Math.max(percentage, 0), 100);

  let status: TokenTrackerStatus = "normal";
  if (percentage >= 80) {
    status = "danger";
  } else if (percentage >= 50) {
    status = "warning";
  } else {
    status = "normal";
  }

  const isExceeded = spend >= budget;

  return {
    currentSpend: spend,
    maxBudget: budget,
    percentage,
    clampedPercentage,
    status,
    isExceeded,
    isUnlimited: false,
    formattedSpend: `$${spend.toFixed(2)}`,
    formattedBudget: `$${budget.toFixed(2)}`,
  };
}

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

export interface TokenTrackerViewProps {
  currentSpend: number;
  maxBudget: number;
  className?: string;
  title?: string;
}

/**
 * Synchronous presentational component for Tremor-styled progress bar & warning banner.
 */
export function TokenTrackerView({
  currentSpend,
  maxBudget,
  className,
  title = "Monthly LLM Token Budget",
}: TokenTrackerViewProps) {
  const result = calculateTokenBudget(currentSpend, maxBudget);

  const statusConfig = {
    normal: {
      barClass: "bg-emerald-500",
      badgeClass: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
      label: "Healthy",
    },
    warning: {
      barClass: "bg-amber-500",
      badgeClass: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
      label: "Approaching Limit",
    },
    danger: {
      barClass: "bg-rose-500",
      badgeClass: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20",
      label: "Critical",
    },
    unlimited: {
      barClass: "bg-primary/40",
      badgeClass: "bg-muted text-muted-foreground border-border",
      label: "Unlimited",
    },
  };

  const currentConfig = statusConfig[result.status];

  return (
    <div
      data-testid="token-tracker"
      className={cn("rounded-xl border border-border bg-card p-5 shadow-xs space-y-4", className)}
    >
      {/* Header: Title, Badge & Spend / Budget */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Coins className="size-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-semibold text-sm text-foreground">{title}</h3>
              <span
                data-testid="token-tracker-badge"
                className={cn(
                  "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium",
                  currentConfig.badgeClass
                )}
              >
                {result.isUnlimited ? "Unlimited / N/A" : `${result.percentage}%`}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              Current calendar month token consumption against tier limit
            </p>
          </div>
        </div>

        <div className="flex items-baseline gap-1.5 sm:text-right">
          <span
            data-testid="token-tracker-spend"
            className="text-lg font-bold tracking-tight text-foreground tabular-nums"
          >
            {result.formattedSpend}
          </span>
          <span className="text-sm text-muted-foreground">/</span>
          <span
            data-testid="token-tracker-budget"
            className="text-sm font-medium text-muted-foreground tabular-nums"
          >
            {result.formattedBudget}
          </span>
        </div>
      </div>

      {/* Progress Bar Track & Indicator */}
      <div className="space-y-1.5">
        <div
          data-testid="token-tracker-progress"
          className="h-2.5 w-full overflow-hidden rounded-full bg-muted/60"
        >
          <div
            data-testid="token-tracker-indicator"
            data-status={result.status}
            className={cn(
              "h-full rounded-full transition-all duration-500",
              currentConfig.barClass
            )}
            style={{ width: `${result.clampedPercentage}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>0%</span>
          {result.isUnlimited ? (
            <span data-testid="token-tracker-unlimited">
              No budget cap applied (Unlimited / N/A)
            </span>
          ) : (
            <span>
              {result.isExceeded
                ? "100% (Cap reached)"
                : `${(100 - result.percentage).toFixed(1)}% remaining`}
            </span>
          )}
          <span>{result.isUnlimited ? "N/A" : "100%"}</span>
        </div>
      </div>

      {/* Exceeded Warning Banner */}
      {result.isExceeded && (
        <div
          role="alert"
          data-testid="token-tracker-warning"
          className="flex items-center gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3.5 text-sm text-destructive"
        >
          <AlertTriangle className="size-4.5 shrink-0 text-destructive" />
          <div className="flex-1">
            <span className="font-semibold">Monthly token budget exceeded.</span>{" "}
            <span className="text-destructive/90">
              Agent runs are currently paused to prevent overage. Upgrade your plan or adjust budget
              limits to resume execution.
            </span>
          </div>
        </div>
      )}
    </div>
  );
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
