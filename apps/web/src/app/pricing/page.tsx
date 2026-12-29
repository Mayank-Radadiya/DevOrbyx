import type { Metadata } from "next";
import { PricingContent } from "./pricing-content";

const title = "DevOrbyx Pricing — Transparent Plans for Fast Teams";

export const metadata: Metadata = {
  title: { absolute: title },
  description:
    "Choose from transparent DevOrbyx plans for your team. Free, Pro, and Enterprise options with predictable quotas, AI PR reviews, deterministic security guardrails, and analytics.",
  openGraph: {
    title,
    description:
      "Simple, predictable pricing plans for autonomous AI code reviews, security guardrails, and engineering velocity analytics.",
  },
};

/** Renders public DevOrbyx plans, their comparison, and pricing FAQs. */
export default function PricingPage() {
  return <PricingContent />;
}
