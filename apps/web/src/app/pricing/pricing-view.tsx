"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { SegmentedControl } from "@/components/redesign/segmented-control";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type BillingInterval = "monthly" | "yearly";

const billingOptions = [
  { value: "monthly", label: "Monthly Billing" },
  { value: "yearly", label: "Annual Billing · Save 20%" },
] as const;

const plans = [
  {
    name: "Free",
    description:
      "For individuals and small open-source projects getting started with automated reviews.",
    href: "/sign-in?plan=free",
    action: "Get Started Free",
    featuresLabel: "Included quotas & features",
    features: [
      "1 active repository",
      "10 PR reviews / month",
      "50 chat queries / month",
      "Standard AST security checks",
      "Community support",
    ],
  },
  {
    name: "Pro",
    description:
      "For fast-moving engineering teams needing high capacity, custom guardrails, and analytics.",
    href: "/sign-in?plan=pro",
    action: "Start Pro Trial",
    featuresLabel: "Everything in Free, plus",
    features: [
      "100 active repositories",
      "500 PR reviews / month",
      "2,000 chat queries / month",
      "Custom AI security guardrails",
      "Real-time SSE telemetry & velocity metrics",
      "Priority email & Discord support",
    ],
  },
  {
    name: "Enterprise",
    description:
      "For enterprise organizations with custom compliance, dedicated VPCs, and unlimited scale.",
    href: "mailto:sales@devorbit.io?subject=DevOrbyx%20Enterprise%20Inquiry",
    action: "Contact Enterprise Sales",
    featuresLabel: "Everything in Pro, plus",
    features: [
      "Unlimited active repositories",
      "Unlimited PR reviews & chat",
      "Custom on-prem / VPC AI deployment",
      "99.99% uptime SLA & 24/7 dedicated support",
      "SOC2 & ISO27001 audit exports",
    ],
  },
] as const;

/** Presents plans and updates the displayed Pro price when the billing interval changes. */
export function PricingView({
  initialInterval = "monthly",
}: { initialInterval?: BillingInterval } = {}) {
  const [interval, setInterval] = useState<BillingInterval>(initialInterval);
  const isAnnual = interval === "yearly";
  const prices = { Free: "$0", Pro: isAnnual ? "$16" : "$20", Enterprise: "Custom" };

  return (
    <>
      <section aria-labelledby="pricing-title" className="max-w-3xl">
        <h1
          id="pricing-title"
          className="scroll-mt-20 text-hero-sm font-medium tracking-display text-balance sm:text-hero-md lg:text-hero-lg"
        >
          Simple Plans for Teams of Every Size
        </h1>
        <p className="mt-4 max-w-[58ch] text-body text-pretty text-text-muted">
          Start for free, then scale seamlessly with custom AI guardrails, high PR review capacity,
          and deep engineering velocity analytics.
        </p>

        <SegmentedControl
          label="Billing interval"
          options={billingOptions}
          value={interval}
          onValueChange={setInterval}
          className="mt-6 w-full max-w-sm"
        />
      </section>

      <section aria-label="Pricing plans" className="grid gap-4 lg:grid-cols-3">
        {plans.map((plan) => {
          const isPro = plan.name === "Pro";
          const isEnterprise = plan.name === "Enterprise";

          return (
            <Card
              key={plan.name}
              variant={isPro ? "default" : "outline"}
              className={cn(
                "grid min-w-0 gap-6 p-5 sm:p-6 lg:row-span-3 lg:grid-rows-subgrid",
                !isPro && "bg-panel"
              )}
            >
              <CardHeader className="gap-2 p-0">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                  <h2 className="text-section font-medium tracking-tight">{plan.name}</h2>
                  {isPro && <Badge variant="secondary">Most Popular</Badge>}
                </div>
                <CardDescription className="leading-relaxed">{plan.description}</CardDescription>
              </CardHeader>

              <CardContent className="grid content-end gap-4 p-0">
                <p
                  className="flex flex-wrap items-baseline gap-x-2 gap-y-1"
                  aria-live={isPro ? "polite" : undefined}
                  aria-atomic={isPro ? true : undefined}
                >
                  <span className="text-display font-medium tracking-display tabular-nums">
                    {prices[plan.name]}
                  </span>
                  {!isEnterprise && (
                    <span className="text-ui text-text-muted">
                      {isPro && isAnnual ? "/ month (billed annually)" : "/ month"}
                    </span>
                  )}
                </p>
                <Button
                  variant={isPro ? "default" : "outline"}
                  className="h-auto min-h-(--target) w-full text-sm motion-reduce:transition-none sm:h-auto"
                  render={isEnterprise ? <a href={plan.href} /> : <Link href={plan.href} />}
                >
                  {plan.action}
                  {isPro && <ArrowRight aria-hidden="true" className="size-4" />}
                </Button>
              </CardContent>

              <CardContent className="space-y-3 border-t border-hairline p-0 pt-4">
                <p className="text-ui font-medium">{plan.featuresLabel}</p>
                <ul className="space-y-2 text-ui text-text-muted tabular-nums">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2">
                      <Check
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0 text-text-muted"
                      />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          );
        })}
      </section>
    </>
  );
}
