"use client";

import { formatSettingsTimestamp } from "@/components/settings/settings-timestamp";
import { useState } from "react";
import { toastManager } from "@/components/ui/toast";
import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress, ProgressTrack, ProgressIndicator } from "@/components/ui/progress";
import { PLANS, type PlanLimits, type PlanTier } from "@/lib/billing/plans";

const BILLING_ERROR_TOAST = {
  title: "Billing Unavailable",
  description: "Unable to connect to the billing provider. Please try again later.",
  type: "error" as const,
};

/** Percent of quota used; null when the limit is unlimited or not positive. */
export function usagePercent(used: number, limit: number): number | null {
  if (!Number.isFinite(limit) || limit <= 0) {
    return null;
  }
  return Math.min(100, Math.max(0, (used / limit) * 100));
}

/** >90% destructive, >=75% warning, otherwise primary. */
export function usageIndicatorClass(percent: number | null): string {
  if (percent === null) {
    return "";
  }
  if (percent > 90) {
    return "bg-destructive";
  }
  if (percent >= 75) {
    return "bg-warning";
  }
  return "bg-primary";
}

interface MetricRowProps {
  label: string;
  used: number;
  limit: number;
}

function MetricRow({ label, used, limit }: MetricRowProps) {
  const percent = usagePercent(used, limit);
  const unlimited = !Number.isFinite(limit);

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums text-foreground">
          {unlimited ? (
            <>
              {`${used} / ∞`}
              <span className="sr-only">Unlimited</span>
            </>
          ) : (
            `${used} / ${limit}`
          )}
        </span>
      </div>
      {percent !== null ? (
        <Progress value={percent} aria-label={label} aria-valuetext={`${used} of ${limit} used`}>
          <ProgressTrack className="h-2 border border-input bg-background">
            <ProgressIndicator className={usageIndicatorClass(percent)} />
          </ProgressTrack>
        </Progress>
      ) : (
        <p className="text-muted-foreground text-xs">Unlimited on your current plan.</p>
      )}
    </div>
  );
}

export interface UsageCardProps {
  orgId: string;
  isOwner: boolean;
  currentPlan: PlanTier;
  activeRepos: number;
  monthlyPrReviews: number;
  monthlyChatQueries: number;
  limits: PlanLimits;
  resetDate: Date;
  hasUsageRecord?: boolean;
}

/** Shows metered usage and the existing upgrade action near the free plan limit. */
export function UsageCard({
  orgId,
  isOwner,
  currentPlan,
  activeRepos,
  monthlyPrReviews,
  monthlyChatQueries,
  limits,
  resetDate,
  hasUsageRecord = true,
}: UsageCardProps) {
  const [isUpgrading, setIsUpgrading] = useState(false);

  const approachingLimit = [
    usagePercent(activeRepos, limits.maxRepos),
    usagePercent(monthlyPrReviews, limits.maxPrReviews),
    usagePercent(monthlyChatQueries, limits.maxChatQueries),
  ].some((percent) => percent !== null && percent >= 75);

  const canUpgrade = isOwner && currentPlan === "free" && approachingLimit;

  const handleUpgrade = async () => {
    if (isUpgrading) return;
    setIsUpgrading(true);
    try {
      const priceId = PLANS.find((plan) => plan.id === "pro")?.stripePriceIds[0];
      if (!priceId) return;
      const res = await fetch(`/api/orgs/${orgId}/billing/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ price_id: priceId }),
      });
      if (!res.ok) {
        toastManager.add(BILLING_ERROR_TOAST);
        return;
      }
      const data: { url?: string } = await res.json();
      if (!data.url) {
        toastManager.add(BILLING_ERROR_TOAST);
        return;
      }
      window.location.href = data.url;
    } catch {
      toastManager.add(BILLING_ERROR_TOAST);
    } finally {
      setIsUpgrading(false);
    }
  };

  const resetLabel = formatSettingsTimestamp(resetDate, "date");

  return (
    <Card variant="outline">
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Usage
        </CardTitle>
        <CardDescription>
          Current consumption against your plan limits for this billing cycle.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!hasUsageRecord && (
          <p className="text-sm text-muted-foreground">No usage recorded this cycle.</p>
        )}
        <MetricRow label="Active Repositories" used={activeRepos} limit={limits.maxRepos} />
        <MetricRow label="AI PR Reviews" used={monthlyPrReviews} limit={limits.maxPrReviews} />
        <MetricRow
          label="AI Chat Queries"
          used={monthlyChatQueries}
          limit={limits.maxChatQueries}
        />
      </CardContent>
      <CardFooter className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
        <p className="text-muted-foreground text-xs tabular-nums">
          Limits will reset on {resetLabel}.
        </p>
        {canUpgrade && (
          <Button onClick={handleUpgrade} disabled={isUpgrading} size="sm">
            {isUpgrading ? (
              <>
                <Spinner className="size-4 motion-reduce:animate-none" />
                Redirecting to Stripe...
              </>
            ) : (
              "Upgrade Plan"
            )}
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
