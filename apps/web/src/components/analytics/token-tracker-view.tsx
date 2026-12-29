import { AlertTriangle } from "lucide-react";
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

export interface TokenTrackerViewProps {
  currentSpend: number;
  maxBudget: number;
  className?: string;
  title?: string;
}

/**
 * Shows the monthly spend and the workspace budget warning.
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
      barClass: "bg-success",
      badgeClass: "bg-surface text-success border-success",
    },
    warning: {
      barClass: "bg-warning",
      badgeClass: "bg-surface text-warning border-warning",
    },
    danger: {
      barClass: "bg-danger",
      badgeClass: "bg-surface text-danger border-danger",
    },
    unlimited: {
      barClass: "bg-surface",
      badgeClass: "bg-muted text-muted-foreground border-border",
    },
  };

  const currentConfig = statusConfig[result.status];

  return (
    <div
      data-testid="token-tracker"
      className={cn("grid max-w-3xl gap-3 rounded-xl border border-hairline bg-panel p-4 sm:px-5", className)}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="text-ui font-medium text-text">{title}</h2>
          <span
            data-testid="token-tracker-badge"
            className={cn("rounded-full border px-2 py-0.5 text-meta font-medium tabular-nums", currentConfig.badgeClass)}
          >
            {result.isUnlimited ? "Unlimited / N/A" : String(result.percentage) + "%"}
          </span>
        </div>

        <div className="flex items-baseline gap-1.5 sm:text-right">
          <span
            data-testid="token-tracker-spend"
            className="text-ui font-medium text-text tabular-nums"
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
          className="relative h-1.5 w-full rounded-full bg-surface ring-1 ring-inset ring-border-control"
          role={result.isUnlimited ? undefined : "meter"}
          aria-label={result.isUnlimited ? undefined : title}
          aria-valuemin={result.isUnlimited ? undefined : 0}
          aria-valuemax={result.isUnlimited ? undefined : 100}
          aria-valuenow={result.isUnlimited ? undefined : result.clampedPercentage}
        >
          <div
            data-testid="token-tracker-indicator"
            data-status={result.status}
            className={cn("h-full rounded-full forced-colors:bg-[Highlight]", currentConfig.barClass)}
            style={{ width: `${result.clampedPercentage}%` }}
          />
          {!result.isUnlimited && (
            <span aria-hidden="true" className="absolute -inset-y-0.5 end-0 w-px bg-text forced-colors:bg-[CanvasText]" />
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-caption tabular-nums text-muted-foreground">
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
          className="flex items-center gap-3 rounded-lg border border-hairline bg-tint-danger p-3 text-ui text-danger"
        >
          <AlertTriangle aria-hidden="true" className="size-4.5 shrink-0 text-destructive" />
          <div className="flex-1">
            <span className="font-semibold">Monthly token budget exceeded.</span>{" "}
            <span className="text-danger">
              Agent runs are currently paused to prevent overage. Upgrade your plan or adjust budget
              limits to resume execution.
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
