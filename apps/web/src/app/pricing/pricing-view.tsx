"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type BillingInterval = "monthly" | "yearly";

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
export function PricingView() {
  const [interval, setInterval] = useState<BillingInterval>("monthly");
  const isAnnual = interval === "yearly";
  const prices = { Free: "$0", Pro: isAnnual ? "$16" : "$20", Enterprise: "Custom" };

  return (
    <>
      <section aria-labelledby="pricing-title" className="mx-auto max-w-2xl text-center">
        <h1
          id="pricing-title"
          className="font-heading text-display leading-tight font-semibold tracking-tight text-balance sm:text-5xl"
        >
          Simple Plans for Teams of Every Size
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-pretty text-muted-foreground">
          Start for free, then scale seamlessly with custom AI guardrails, high PR review capacity,
          and deep engineering velocity analytics.
        </p>

        <div
          role="group"
          aria-label="Billing interval"
          className="mt-8 inline-flex max-w-full flex-wrap justify-center gap-1 rounded-xl border border-border bg-surface p-1"
        >
          <Button
            variant={isAnnual ? "outline" : "default"}
            aria-pressed={!isAnnual}
            onClick={() => setInterval("monthly")}
            className="h-11 text-sm motion-reduce:transition-none"
          >
            Monthly Billing
          </Button>
          <Button
            variant={isAnnual ? "default" : "outline"}
            aria-pressed={isAnnual}
            onClick={() => setInterval("yearly")}
            className="h-11 text-sm motion-reduce:transition-none"
          >
            <span>Annual Billing</span>
            <span className={cn("text-xs tabular-nums", !isAnnual && "text-success")}>
              Save 20%
            </span>
          </Button>
        </div>
      </section>

      <section aria-label="Pricing plans" className="grid gap-4 lg:grid-cols-3">
        {plans.map((plan) => {
          const isPro = plan.name === "Pro";
          const isEnterprise = plan.name === "Enterprise";

          return (
            <Card
              key={plan.name}
              className={cn(
                "grid min-w-0 gap-6 bg-background p-6 lg:row-span-3 lg:grid-rows-subgrid",
                isPro && "border-primary bg-surface"
              )}
            >
              <CardHeader className="gap-2 p-0">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                  <h2 className="font-heading text-xl font-semibold">{plan.name}</h2>
                  {isPro && <Badge className="px-2">Most Popular</Badge>}
                </div>
                <CardDescription className="leading-relaxed">{plan.description}</CardDescription>
              </CardHeader>

              <CardContent className="grid content-end gap-4 p-0">
                <p
                  className="flex flex-wrap items-baseline gap-x-2 gap-y-1"
                  aria-live={isPro ? "polite" : undefined}
                  aria-atomic={isPro ? true : undefined}
                >
                  <span className="text-display leading-none font-semibold tracking-tight tabular-nums">
                    {prices[plan.name]}
                  </span>
                  {!isEnterprise && (
                    <span className="text-sm text-muted-foreground">
                      {isPro && isAnnual ? "/ month (billed annually)" : "/ month"}
                    </span>
                  )}
                </p>
                <Button
                  variant={isPro ? "default" : "outline"}
                  className="h-11 w-full text-sm motion-reduce:transition-none"
                  render={isEnterprise ? <a href={plan.href} /> : <Link href={plan.href} />}
                >
                  {plan.action}
                  {isPro && <ArrowRight aria-hidden="true" className="size-4" />}
                </Button>
              </CardContent>

              <CardContent className="space-y-3 border-t border-border p-0 pt-4">
                <p className="text-sm font-semibold">{plan.featuresLabel}</p>
                <ul className="space-y-2 text-sm leading-relaxed text-muted-foreground tabular-nums">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2">
                      <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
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
