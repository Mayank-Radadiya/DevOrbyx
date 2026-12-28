import type { Metadata } from "next";
import { MarketingHeader } from "@/components/marketing/marketing-header";
import { MarketingFooter } from "@/components/marketing/marketing-footer";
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

export default function PricingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      {/* Global Marketing Header */}
      <MarketingHeader />

      {/* Main Interactive Pricing Section */}
      <main className="flex-1">
        <PricingView />
      </main>

      {/* Global Marketing Footer */}
      <MarketingFooter />
    </div>
  );
}
