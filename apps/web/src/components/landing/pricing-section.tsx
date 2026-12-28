import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SectionHeader } from "@/components/landing/section-header";

const PLANS = [
  {
    name: "Pro",
    price: "$20",
    interval: "/mo per repo",
    description:
      "100 repos · BYOK (Bring Your Own Key) · Custom No-Go Zones · SSE telemetry feed · Priority support",
    href: "/sign-in?plan=pro",
    action: "Start 14-day trial",
    recommended: true,
  },
  {
    name: "Free",
    price: "$0",
    description: "1 repo · 10 governed runs/mo · Standard blast radius caps",
    href: "/sign-in?plan=free",
    action: "Connect a repo",
  },
  {
    name: "Enterprise",
    price: "Custom",
    description: "Unlimited scale · VPC/on-prem deploy · SSO/SAML · Audit log export · SLA",
    href: "mailto:eng@devorbyx.io",
    action: "Talk to engineering",
  },
];

/** Shows the landing plan summary and links to each plan's existing next step. */
export function PricingSection() {
  return (
    <section id="pricing" className="scroll-mt-28 border-y border-border bg-surface py-12 lg:py-16">
      <div className="mx-auto max-w-7xl px-6 lg:px-12">
        <SectionHeader align="center" title="Pay for what ships, not seats." />
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {PLANS.map((plan) => (
            <Card key={plan.name} className="flex min-w-0 flex-col bg-bg p-6 lg:p-8">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <h3 className="text-xl font-medium">{plan.name}</h3>
                {plan.recommended && (
                  <Badge variant="secondary" className="px-2">
                    Recommended
                  </Badge>
                )}
              </div>
              <div className="mt-4 flex flex-wrap items-baseline gap-x-2">
                <span className="text-display font-medium tabular-nums">{plan.price}</span>
                {plan.interval && (
                  <span className="text-caption text-text-muted">{plan.interval}</span>
                )}
              </div>
              <p className="mt-3 mb-6 flex-1 text-ui leading-relaxed text-text-muted">
                {plan.description}
              </p>
              <Button
                variant={plan.recommended ? "default" : "outline"}
                render={<Link href={plan.href} />}
                className="min-h-11 w-full text-ui"
              >
                {plan.action}
                {plan.recommended && <ArrowRight aria-hidden className="size-4" />}
              </Button>
            </Card>
          ))}
        </div>
      </div>
    </section>
  );
}
