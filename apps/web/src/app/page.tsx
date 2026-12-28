import type { Metadata } from "next";
import { Hero } from "@/components/landing/hero";
import { Nav } from "@/components/landing/nav";
import { Footer } from "@/components/landing/footer";
import { CredibilityBar } from "@/components/landing/credibility-bar";
import { ProblemFraming } from "@/components/landing/problem-framing";
import { CoreMechanics } from "@/components/landing/core-mechanics";
import { GovernanceLoop } from "@/components/landing/governance-loop";
import { PolicyShowcase } from "@/components/landing/policy-showcase";
import { Differentiation } from "@/components/landing/differentiation-v2";
import { SocialProof } from "@/components/landing/social-proof";
import { PricingSection } from "@/components/landing/pricing-section";
import { FaqSection } from "@/components/landing/faq-section";
import { FinalCtaSection } from "@/components/landing/final-cta-section";

export const dynamic = "force-static";
export const revalidate = 3600;

export const metadata: Metadata = {
  title: "DevOrbyx — AI Agents Write Code. Your Team Writes the Rules.",
  description:
    "Define who can dispatch agents, what code they can touch, and what they can spend — the governance and trust layer for AI coding agents.",
  openGraph: {
    title: "DevOrbyx — AI Agents Write Code. Your Team Writes the Rules.",
    description:
      "Define who can dispatch agents, what code they can touch, and what they can spend.",
    type: "website",
    siteName: "DevOrbyx",
    images: [
      {
        url: "/images/hero-beams.jpg",
        width: 1200,
        height: 630,
        alt: "DevOrbyx — AI Agents Write Code. Your Team Writes the Rules.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "DevOrbyx — AI Agents Write Code. Your Team Writes the Rules.",
    description:
      "Define who can dispatch agents, what code they can touch, and what they can spend.",
    images: ["/images/hero-beams.jpg"],
  },
};

/** Renders the public DevOrbyx landing page. */
export default function HomePage() {
  return (
    <>
      <Nav />
      <div className="bg-bg text-text">
        <Hero />
        <CredibilityBar />
        <ProblemFraming />
        <CoreMechanics />
        <GovernanceLoop />
        <PolicyShowcase />
        <Differentiation />
        <SocialProof />
        <PricingSection />
        <FaqSection />
        <FinalCtaSection />
      </div>
      <Footer />
    </>
  );
}
