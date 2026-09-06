"use client";

import { useState } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toastManager } from "@/components/ui/toast";
import { Spinner } from "@/components/ui/spinner";
import { PLANS } from "@/lib/billing/plans";
import { cn } from "@/lib/utils";
import { analytics } from "@/lib/analytics/client";
import type { WizardOrg } from "./wizard";

interface StepPlanProps {
  org: WizardOrg;
  onNext: () => void;
  onBack: () => void;
}

const freePlan = PLANS.find((p) => p.id === "free")!;
const proPlan = PLANS.find((p) => p.id === "pro")!;

/**
 * Wizard Step 3: Select Plan (Task 170).
 * Free finalizes onboarding via PATCH onboardingCompleted and advances to
 * Step 4. Pro does the same, then hands off to Stripe Checkout (Task 160).
 */
export function StepPlan({ org, onNext, onBack }: StepPlanProps) {
  const [pending, setPending] = useState<"free" | "pro" | null>(null);

  const finalizeOnboarding = async (): Promise<boolean> => {
    const res = await fetch(`/api/orgs/${org.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ onboardingCompleted: true }),
    });
    return res.ok;
  };

  const handleFree = async () => {
    if (pending) return;
    setPending("free");
    try {
      if (await finalizeOnboarding()) {
        onNext();
      } else {
        toastManager.add({
          title: "Could not save plan",
          description: "Failed to finalize onboarding. Please try again.",
          type: "error",
        });
      }
    } catch {
      toastManager.add({
        title: "Could not save plan",
        description: "A network error occurred. Please try again.",
        type: "error",
      });
    } finally {
      setPending(null);
    }
  };

  const handlePro = async () => {
    if (pending) return;
    setPending("pro");
    try {
      if (!(await finalizeOnboarding())) {
        toastManager.add({
          title: "Could not save plan",
          description: "Failed to finalize onboarding. Please try again.",
          type: "error",
        });
        return;
      }
      const res = await fetch(`/api/orgs/${org.id}/billing/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ price_id: proPlan.stripePriceIds[0] }),
      });
      const data: { url?: string } = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        toastManager.add({
          title: "Billing Unavailable",
          description: "Unable to connect to the billing provider. Please try again later.",
          type: "error",
        });
        return;
      }
      analytics.track("checkout_initiated", {
        plan: "pro",
        billing_interval: "monthly",
      });
      try {
        if (typeof window !== "undefined" && window.sessionStorage) {
          window.sessionStorage.setItem(
            "devorbit_onboarding_completed",
            JSON.stringify({ org_id: org.id })
          );
        }
      } catch {
        // Storage access may be restricted; ignore
      }
      window.location.href = data.url;
    } catch {
      toastManager.add({
        title: "Billing Unavailable",
        description: "Unable to connect to the billing provider. Please try again later.",
        type: "error",
      });
    } finally {
      setPending(null);
    }
  };

  const cards = [
    {
      id: "free" as const,
      plan: freePlan,
      cta: "Continue with Free",
      onClick: handleFree,
    },
    {
      id: "pro" as const,
      plan: proPlan,
      cta: `Upgrade to Pro — $${proPlan.monthlyPrice}/mo`,
      onClick: handlePro,
    },
  ];

  return (
    <div className="space-y-6" data-testid="step-plan">
      <div>
        <h2 className="text-lg font-semibold">Select a plan</h2>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Start free, upgrade when your team grows. You can change plans anytime.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {cards.map(({ id, plan, cta, onClick }) => (
          <div
            key={id}
            className={cn(
              "flex flex-col rounded-2xl border p-5",
              id === "pro"
                ? "border-blue-500/50 bg-blue-500/[0.04]"
                : "border-zinc-200 dark:border-white/10"
            )}
            data-testid={`plan-card-${id}`}
          >
            <div className="text-base font-semibold">{plan.name}</div>
            <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{plan.description}</div>
            <div className="mt-3 flex items-baseline gap-1">
              <span className="text-2xl font-bold">
                {plan.monthlyPrice === null ? "$0" : `$${plan.monthlyPrice}`}
              </span>
              <span className="text-xs text-zinc-500">/ month</span>
            </div>
            <ul className="mt-4 flex-1 space-y-2">
              {plan.features.map((f) => (
                <li
                  key={f}
                  className="flex items-start gap-2 text-xs text-zinc-600 dark:text-zinc-400"
                >
                  <Check className="size-3.5 shrink-0 translate-y-0.5 text-emerald-500" />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
            <Button
              onClick={onClick}
              disabled={pending !== null}
              variant={id === "pro" ? "default" : "outline"}
              className="mt-5 w-full"
              data-testid={`plan-select-${id}-btn`}
            >
              {pending === id ? (
                <>
                  <Spinner className="size-4" />
                  {id === "pro" ? "Redirecting to Stripe…" : "Saving…"}
                </>
              ) : (
                cta
              )}
            </Button>
          </div>
        ))}
      </div>

      <div>
        <Button
          variant="outline"
          onClick={onBack}
          disabled={pending !== null}
          data-testid="step-plan-back-btn"
        >
          <ArrowLeft className="size-4" />
          Back
        </Button>
      </div>
    </div>
  );
}
