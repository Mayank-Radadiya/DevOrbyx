"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { toastManager } from "@/components/ui/toast";
import { Spinner } from "@/components/ui/spinner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { PLANS, type PlanPricing, type PlanTier } from "@/lib/billing/plans";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { cn } from "@/lib/utils";

const BILLING_ERROR_TOAST = {
  title: "Billing Unavailable",
  description: "Unable to connect to the billing provider. Please try again later.",
  type: "error" as const,
};

interface PricingCardProps {
  plan: PlanPricing;
  currentPlan: PlanTier;
  orgId: string;
  isOwner: boolean;
}

/** Displays a plan and enables checkout for eligible owners once the button is interactive. */
export function PricingCard({ plan, currentPlan, orgId, isOwner }: PricingCardProps) {
  const isHydrated = useHydrated();
  const [isLoading, setIsLoading] = useState(false);
  const isCurrentPlan = currentPlan === plan.id;
  const canUpgrade =
    isOwner && !isCurrentPlan && plan.id === "pro" && plan.stripePriceIds.length > 0;

  const handleUpgrade = async () => {
    if (isLoading) return;
    setIsLoading(true);
    try {
      const res = await fetch(`/api/orgs/${orgId}/billing/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ price_id: plan.stripePriceIds[0] }),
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
      setIsLoading(false);
    }
  };

  return (
    <Card
      className={cn(
        "flex flex-col",
        plan.id === "pro" && "border-primary/40 shadow-sm",
        isCurrentPlan && "border-primary"
      )}
    >
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>{plan.name}</CardTitle>
          {isCurrentPlan && <Badge variant="secondary">Current Plan</Badge>}
        </div>
        <CardDescription>{plan.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex-1 space-y-4">
        <div className="flex items-baseline gap-1.5">
          <span className="text-3xl font-bold tracking-tight text-foreground">
            {plan.id === "enterprise"
              ? "Custom"
              : plan.monthlyPrice === null
                ? "$0"
                : `$${plan.monthlyPrice}`}
          </span>
          <span className="text-muted-foreground text-sm">
            {plan.id === "enterprise" ? "contact sales" : "/ month"}
          </span>
        </div>
        <ul className="space-y-2.5">
          {plan.features.map((feature) => (
            <li key={feature} className="flex items-start gap-2 text-muted-foreground text-sm">
              <Check className="size-4 shrink-0 translate-y-0.5 text-primary" />
              <span>{feature}</span>
            </li>
          ))}
        </ul>
      </CardContent>
      <CardFooter>
        {canUpgrade ? (
          <Button onClick={handleUpgrade} disabled={!isHydrated || isLoading} className="w-full">
            {isLoading ? (
              <>
                <Spinner className="size-4" />
                Redirecting to Stripe...
              </>
            ) : (
              `Upgrade to ${plan.name}`
            )}
          </Button>
        ) : (
          <Button variant="outline" className="w-full" disabled>
            {isCurrentPlan ? "Your Current Plan" : "Contact Sales"}
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}

export function PricingCards({
  currentPlan,
  orgId,
  isOwner,
}: Pick<PricingCardProps, "currentPlan" | "orgId" | "isOwner">) {
  return (
    <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
      {PLANS.map((plan) => (
        <PricingCard
          key={plan.id}
          plan={plan}
          currentPlan={currentPlan}
          orgId={orgId}
          isOwner={isOwner}
        />
      ))}
    </div>
  );
}

export function ManageSubscriptionButton({ orgId }: { orgId: string }) {
  const [isLoading, setIsLoading] = useState(false);

  const handleManage = async () => {
    if (isLoading) return;
    setIsLoading(true);
    try {
      const res = await fetch(`/api/orgs/${orgId}/billing/portal`, { method: "POST" });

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
      setIsLoading(false);
    }
  };

  return (
    <Button variant="outline" onClick={handleManage} disabled={isLoading}>
      {isLoading ? (
        <>
          <Spinner className="size-4" />
          Opening Stripe Portal...
        </>
      ) : (
        "Manage Subscription"
      )}
    </Button>
  );
}
