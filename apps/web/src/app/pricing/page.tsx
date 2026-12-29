import type { Metadata } from "next";
import { MarketingHeader } from "@/components/marketing/marketing-header";
import { MarketingFooter } from "@/components/marketing/marketing-footer";
import { PricingComparison } from "./pricing-comparison";
import { PricingFaq } from "./pricing-faq";
import { PricingView } from "./pricing-view";

export const metadata: Metadata = {
  title: "DevOrbyx Pricing — Transparent Plans for Fast Teams",
  description:
    "Choose from transparent DevOrbyx plans for your team. Free, Pro, and Enterprise options with predictable quotas, AI PR reviews, deterministic security guardrails, and analytics.",
  openGraph: {
    title: "DevOrbyx Pricing — Transparent Plans for Fast Teams",
    description:
      "Simple, predictable pricing plans for autonomous AI code reviews, security guardrails, and engineering velocity analytics.",
  },
};

/** Renders public DevOrbyx plans, their comparison, and pricing FAQs. */
export default function PricingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <MarketingHeader />

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-12 px-4 py-12 sm:px-6 sm:py-16 lg:space-y-16 lg:px-8">
        <PricingView />
        <PricingComparison />
        <PricingFaq />
      </main>

      <MarketingFooter />
    </div>
  );
}
