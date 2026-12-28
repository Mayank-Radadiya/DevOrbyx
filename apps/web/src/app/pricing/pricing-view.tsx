"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Sparkles, HelpCircle, ArrowRight, Zap, ShieldCheck, Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

type BillingInterval = "monthly" | "yearly";

export function PricingView() {
  const [interval, setInterval] = useState<BillingInterval>("monthly");

  const proPrice = interval === "yearly" ? 16 : 20;

  return (
    <div className="space-y-20 pb-20">
      {/* Header & Hero */}
      <section className="text-center max-w-3xl mx-auto space-y-5 pt-8 sm:pt-12">
        <Badge variant="outline" className="text-xs uppercase tracking-wider text-primary">
          Predictable Pricing
        </Badge>
        <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-foreground">
          Simple Plans for Teams of Every Size
        </h1>
        <p className="text-base sm:text-lg text-muted-foreground leading-relaxed">
          Start for free, then scale seamlessly with custom AI guardrails, high PR review capacity,
          and deep engineering velocity analytics.
        </p>

        {/* Billing Interval Toggle */}
        <div className="flex items-center justify-center gap-3 pt-4">
          <div className="inline-flex items-center rounded-full border border-border/80 bg-muted/40 p-1 shadow-inner">
            <button
              type="button"
              onClick={() => setInterval("monthly")}
              className={cn(
                "rounded-full px-4 py-1.5 text-xs font-semibold transition-all",
                interval === "monthly"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              Monthly Billing
            </button>
            <button
              type="button"
              onClick={() => setInterval("yearly")}
              className={cn(
                "rounded-full px-4 py-1.5 text-xs font-semibold transition-all flex items-center gap-1.5",
                interval === "yearly"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <span>Annual Billing</span>
              <span className="rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 px-1.5 py-0.2 text-[10px] font-bold">
                Save 20%
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* Pricing Cards Grid */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-8 lg:grid-cols-3 items-stretch">
          {/* Free Tier */}
          <Card className="flex flex-col border-border/60 bg-card/60 relative">
            <CardHeader className="space-y-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-xl">Free</CardTitle>
                <div className="size-8 rounded-lg bg-muted flex items-center justify-center text-muted-foreground">
                  <Zap className="size-4" />
                </div>
              </div>
              <CardDescription className="min-h-[40px]">
                For individuals and small open-source projects getting started with automated
                reviews.
              </CardDescription>
            </CardHeader>

            <CardContent className="flex-1 space-y-6">
              <div className="flex items-baseline gap-1.5">
                <span className="text-4xl font-extrabold tracking-tight text-foreground font-mono">
                  $0
                </span>
                <span className="text-sm text-muted-foreground">/ month</span>
              </div>

              <div className="space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Included Quotas & Features:
                </div>
                <ul className="space-y-2.5 text-sm text-muted-foreground">
                  <li className="flex items-start gap-2.5">
                    <Check className="size-4 shrink-0 text-primary translate-y-0.5" />
                    <span>1 active repository</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="size-4 shrink-0 text-primary translate-y-0.5" />
                    <span>10 PR reviews / month</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="size-4 shrink-0 text-primary translate-y-0.5" />
                    <span>50 chat queries / month</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="size-4 shrink-0 text-primary translate-y-0.5" />
                    <span>Standard AST security checks</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="size-4 shrink-0 text-primary translate-y-0.5" />
                    <span>Community support</span>
                  </li>
                </ul>
              </div>
            </CardContent>

            <CardFooter className="pt-4">
              <Link href="/sign-in?plan=free" className="w-full">
                <Button variant="outline" className="w-full">
                  Get Started Free
                </Button>
              </Link>
            </CardFooter>
          </Card>

          {/* Pro Tier (Featured) */}
          <Card className="flex flex-col border-primary/50 bg-card shadow-lg relative ring-1 ring-primary/30">
            {/* Featured Badge */}
            <div className="absolute -top-3.5 left-1/2 -translate-x-1/2">
              <Badge className="bg-primary text-primary-foreground text-xs font-semibold py-0.5 px-3 shadow-sm gap-1">
                <Sparkles className="size-3" />
                <span>Most Popular</span>
              </Badge>
            </div>

            <CardHeader className="space-y-2 pt-8">
              <div className="flex items-center justify-between">
                <CardTitle className="text-xl text-primary">Pro</CardTitle>
                <div className="size-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
                  <ShieldCheck className="size-4" />
                </div>
              </div>
              <CardDescription className="min-h-[40px]">
                For fast-moving engineering teams needing high capacity, custom guardrails, and
                analytics.
              </CardDescription>
            </CardHeader>

            <CardContent className="flex-1 space-y-6">
              <div className="flex items-baseline gap-1.5">
                <span className="text-4xl font-extrabold tracking-tight text-foreground font-mono">
                  ${proPrice}
                </span>
                <span className="text-sm text-muted-foreground">
                  / month {interval === "yearly" && "(billed annually)"}
                </span>
              </div>

              <div className="space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Everything in Free, plus:
                </div>
                <ul className="space-y-2.5 text-sm text-muted-foreground">
                  <li className="flex items-start gap-2.5 text-foreground font-medium">
                    <Check className="size-4 shrink-0 text-primary translate-y-0.5" />
                    <span>100 active repositories</span>
                  </li>
                  <li className="flex items-start gap-2.5 text-foreground font-medium">
                    <Check className="size-4 shrink-0 text-primary translate-y-0.5" />
                    <span>500 PR reviews / month</span>
                  </li>
                  <li className="flex items-start gap-2.5 text-foreground font-medium">
                    <Check className="size-4 shrink-0 text-primary translate-y-0.5" />
                    <span>2,000 chat queries / month</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="size-4 shrink-0 text-primary translate-y-0.5" />
                    <span>Custom AI security guardrails</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="size-4 shrink-0 text-primary translate-y-0.5" />
                    <span>Real-time SSE telemetry & velocity metrics</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="size-4 shrink-0 text-primary translate-y-0.5" />
                    <span>Priority email & Discord support</span>
                  </li>
                </ul>
              </div>
            </CardContent>

            <CardFooter className="pt-4">
              <Link href="/sign-in?plan=pro" className="w-full">
                <Button className="w-full shadow-md font-semibold gap-1.5">
                  <span>Start Pro Trial</span>
                  <ArrowRight className="size-4" />
                </Button>
              </Link>
            </CardFooter>
          </Card>

          {/* Enterprise Tier */}
          <Card className="flex flex-col border-border/60 bg-card/60 relative">
            <CardHeader className="space-y-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-xl">Enterprise</CardTitle>
                <div className="size-8 rounded-lg bg-muted flex items-center justify-center text-muted-foreground">
                  <Building2 className="size-4" />
                </div>
              </div>
              <CardDescription className="min-h-[40px]">
                For enterprise organizations with custom compliance, dedicated VPCs, and unlimited
                scale.
              </CardDescription>
            </CardHeader>

            <CardContent className="flex-1 space-y-6">
              <div className="flex items-baseline gap-1.5">
                <span className="text-4xl font-extrabold tracking-tight text-foreground font-mono">
                  Custom
                </span>
              </div>

              <div className="space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Everything in Pro, plus:
                </div>
                <ul className="space-y-2.5 text-sm text-muted-foreground">
                  <li className="flex items-start gap-2.5">
                    <Check className="size-4 shrink-0 text-primary translate-y-0.5" />
                    <span>
                      <strong>Unlimited</strong> active repositories
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="size-4 shrink-0 text-primary translate-y-0.5" />
                    <span>
                      <strong>Unlimited</strong> PR reviews & chat
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="size-4 shrink-0 text-primary translate-y-0.5" />
                    <span>Custom on-prem / VPC AI deployment</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="size-4 shrink-0 text-primary translate-y-0.5" />
                    <span>99.99% uptime SLA & 24/7 dedicated support</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="size-4 shrink-0 text-primary translate-y-0.5" />
                    <span>SOC2 & ISO27001 audit exports</span>
                  </li>
                </ul>
              </div>
            </CardContent>

            <CardFooter className="pt-4">
              <a
                href="mailto:sales@devorbit.io?subject=DevOrbyx%20Enterprise%20Inquiry"
                className="w-full"
              >
                <Button variant="outline" className="w-full">
                  Contact Enterprise Sales
                </Button>
              </a>
            </CardFooter>
          </Card>
        </div>
      </section>

      {/* Feature Comparison Matrix */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="text-center space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Compare Plan Features & Quotas
          </h2>
          <p className="text-sm text-muted-foreground">
            Detailed breakdown of capabilities across all tiers.
          </p>
        </div>

        <div className="rounded-2xl border border-border/60 bg-card overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="border-border/60 bg-muted/30">
                <TableHead className="w-1/3">Feature</TableHead>
                <TableHead className="text-center">Free</TableHead>
                <TableHead className="text-center text-primary font-semibold">Pro</TableHead>
                <TableHead className="text-center">Enterprise</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell className="font-medium">Active Repositories</TableCell>
                <TableCell className="text-center font-mono text-xs">1</TableCell>
                <TableCell className="text-center font-mono text-xs text-primary font-bold">
                  100
                </TableCell>
                <TableCell className="text-center font-mono text-xs">Unlimited</TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Monthly PR Reviews</TableCell>
                <TableCell className="text-center font-mono text-xs">10</TableCell>
                <TableCell className="text-center font-mono text-xs text-primary font-bold">
                  500
                </TableCell>
                <TableCell className="text-center font-mono text-xs">Unlimited</TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Project Brain Chat Queries</TableCell>
                <TableCell className="text-center font-mono text-xs">50</TableCell>
                <TableCell className="text-center font-mono text-xs text-primary font-bold">
                  2,000
                </TableCell>
                <TableCell className="text-center font-mono text-xs">Unlimited</TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Deterministic Security Guardrails</TableCell>
                <TableCell className="text-center text-xs">Standard</TableCell>
                <TableCell className="text-center text-xs text-primary font-bold">
                  Custom Rules
                </TableCell>
                <TableCell className="text-center text-xs">Custom + On-Prem</TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Real-Time SSE Telemetry</TableCell>
                <TableCell className="text-center text-xs text-muted-foreground">—</TableCell>
                <TableCell className="text-center text-xs text-emerald-500 font-bold">
                  ✓ Included
                </TableCell>
                <TableCell className="text-center text-xs text-emerald-500 font-bold">
                  ✓ Included
                </TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Personal Access Tokens (PAT)</TableCell>
                <TableCell className="text-center text-xs text-emerald-500 font-bold">
                  ✓ Included
                </TableCell>
                <TableCell className="text-center text-xs text-emerald-500 font-bold">
                  ✓ Included
                </TableCell>
                <TableCell className="text-center text-xs text-emerald-500 font-bold">
                  ✓ Included
                </TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Support Level</TableCell>
                <TableCell className="text-center text-xs text-muted-foreground">
                  Community
                </TableCell>
                <TableCell className="text-center text-xs text-primary font-bold">
                  Priority Email & Discord
                </TableCell>
                <TableCell className="text-center text-xs">24/7 Dedicated SLA</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </section>

      {/* FAQ Section */}
      <section className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="text-center space-y-2">
          <Badge variant="outline" className="text-xs uppercase tracking-wider text-primary">
            Got Questions?
          </Badge>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Frequently Asked Questions
          </h2>
        </div>

        <div className="grid gap-4">
          <Card className="border-border/60 bg-card/40 p-6 space-y-2">
            <h3 className="font-semibold text-foreground flex items-center gap-2 text-sm sm:text-base">
              <HelpCircle className="size-4 text-primary shrink-0" />
              <span>Can I upgrade or downgrade at any time?</span>
            </h3>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed pl-6">
              Yes. You can upgrade from Free to Pro or switch between billing intervals at any time
              directly in your Organization Settings. Prorated credits are automatically applied by
              Stripe.
            </p>
          </Card>

          <Card className="border-border/60 bg-card/40 p-6 space-y-2">
            <h3 className="font-semibold text-foreground flex items-center gap-2 text-sm sm:text-base">
              <HelpCircle className="size-4 text-primary shrink-0" />
              <span>Do you train AI models on our proprietary code?</span>
            </h3>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed pl-6">
              Never. DevOrbyx maintains a strict zero-retention code privacy policy. Code snippets
              are processed in ephemeral memory for the duration of the review and never stored or
              used for model retraining.
            </p>
          </Card>

          <Card className="border-border/60 bg-card/40 p-6 space-y-2">
            <h3 className="font-semibold text-foreground flex items-center gap-2 text-sm sm:text-base">
              <HelpCircle className="size-4 text-primary shrink-0" />
              <span>What happens if my team exceeds monthly PR review quotas?</span>
            </h3>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed pl-6">
              If you reach your plan quota, you will receive an in-app alert. You can upgrade to Pro
              or contact us for temporary limit increases. Existing code reviews are never
              interrupted.
            </p>
          </Card>

          <Card className="border-border/60 bg-card/40 p-6 space-y-2">
            <h3 className="font-semibold text-foreground flex items-center gap-2 text-sm sm:text-base">
              <HelpCircle className="size-4 text-primary shrink-0" />
              <span>How does GitHub App integration work?</span>
            </h3>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed pl-6">
              DevOrbyx connects via standard GitHub Webhooks. When a pull request is opened or
              updated, our deterministic guardrails and AI agents automatically analyze the diff and
              leave comments.
            </p>
          </Card>
        </div>
      </section>
    </div>
  );
}
