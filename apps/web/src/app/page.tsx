import type { Metadata } from "next";
import { Hero } from "@/components/landing/hero";
import { Nav } from "@/components/landing/nav";
import { Footer } from "@/components/landing/footer";
import { SmoothScroll } from "@/components/landing/smooth-scroll";
import { LogoStrip } from "@/components/landing/logo-strip";
import { Features } from "@/components/landing/features";
import { HowItWorks } from "@/components/landing/how-it-works";
import { LiveDemo } from "@/components/landing/live-demo";
import { PricingTeaser } from "@/components/landing/pricing-teaser";
import { Faq } from "@/components/landing/faq";
import { FinalCta } from "@/components/landing/final-cta";

export const metadata: Metadata = {
  title: "DevOrbyx — The Governance Plane for AI Coding Agents",
  description:
    "Give AI coding agents a role. Not the keys. Enforce hard spend caps, No-Go Zones, and blast-radius limits before a single line of AI code touches your repo.",
  openGraph: {
    title: "DevOrbyx — The Governance Plane for AI Coding Agents",
    description:
      "Enforce hard spend caps, No-Go Zones, and blast-radius limits before a single line of AI code touches your repo. Built for engineering leads and maintainers.",
    type: "website",
    siteName: "DevOrbyx",
  },
  twitter: {
    card: "summary_large_image",
    title: "DevOrbyx — The Governance Plane for AI Coding Agents",
    description:
      "Enforce hard spend caps, No-Go Zones, and blast-radius limits before a single line of AI code touches your repo.",
  },
};

export default function HomePage() {
  return (
    <SmoothScroll>
      <Nav />
      <main>
        <Hero />
        <div className="bg-white text-neutral-900">
          <LogoStrip />
          <Features />
          <HowItWorks />
          <LiveDemo />
          <PricingTeaser />
          <Faq />
        </div>
        <div className="bg-white">
          <FinalCta />
          <Footer />
        </div>
      </main>
    </SmoothScroll>
  );
}
