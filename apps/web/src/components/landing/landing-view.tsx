import type { ReactNode } from "react";
import { CoreMechanics } from "@/components/landing/core-mechanics";
import { Differentiation } from "@/components/landing/differentiation-v2";
import { FaqSection } from "@/components/landing/faq-section";
import { FinalCtaSection } from "@/components/landing/final-cta-section";
import { Footer } from "@/components/landing/footer";
import { GovernanceLoop } from "@/components/landing/governance-loop";
import { Hero } from "@/components/landing/hero";
import { Nav } from "@/components/landing/nav";
import { PolicyShowcase } from "@/components/landing/policy-showcase";
import { ProblemFraming } from "@/components/landing/problem-framing";
import { PricingSection } from "@/components/landing/pricing-section";
import { SocialProof } from "@/components/landing/social-proof";

interface LandingViewProps {
  heroWaitlist?: ReactNode;
  finalWaitlist?: ReactNode;
}

/** Renders the public landing view and its two waitlist placements. */
export function LandingView({ heroWaitlist, finalWaitlist }: LandingViewProps = {}) {
  return (
    <>
      <a
        href="#landing-content"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-2 focus:z-[60] focus:rounded-lg focus:bg-bg focus:px-4 focus:py-2"
      >
        Skip to main content
      </a>
      <Nav />
      <div id="landing-content" tabIndex={-1} className="scroll-mt-16 bg-bg text-text">
        <Hero waitlist={heroWaitlist} />
        <GovernanceLoop />
        <ProblemFraming />
        <CoreMechanics />
        <PolicyShowcase />
        <Differentiation />
        <SocialProof />
        <PricingSection />
        <FaqSection />
        <FinalCtaSection waitlist={finalWaitlist} className="lg:pb-16" />
      </div>
      <Footer />
    </>
  );
}
