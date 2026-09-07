import type { Metadata } from "next";
import { Hero } from "@/components/landing/hero";
import { Nav } from "@/components/landing/nav";
import { Footer } from "@/components/landing/footer";
import { Features } from "@/components/landing/features";
import { HowItWorks } from "@/components/landing/how-it-works";
import { PricingTeaser } from "@/components/landing/pricing-teaser";
import { Faq } from "@/components/landing/faq";
import { FinalCta } from "@/components/landing/final-cta";

export const dynamic = "force-static";
export const revalidate = 3600;

export const metadata: Metadata = {
  title: "DevOrbyx — Ship Software with Agents, Kept on Rails",
  description:
    "Deterministic AI reviews, human-in-the-loop gates, BYOK, and ephemeral sandboxes — one platform for AI coding agents to do real engineering work.",
  openGraph: {
    title: "DevOrbyx — Ship Software with Agents, Kept on Rails",
    description:
      "Deterministic AI reviews, human-in-the-loop gates, BYOK, and ephemeral sandboxes.",
    type: "website",
    siteName: "DevOrbyx",
    images: [
      {
        url: "/images/hero-beams.jpg",
        width: 1200,
        height: 630,
        alt: "DevOrbyx — Ship Software with Agents, Kept on Rails",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "DevOrbyx — Ship Software with Agents, Kept on Rails",
    description:
      "Deterministic AI reviews, human-in-the-loop gates, BYOK, and ephemeral sandboxes.",
    images: ["/images/hero-beams.jpg"],
  },
};

export default function HomePage() {
  return (
    <>
      <Nav />
      <main className="bg-[#0d0b0f] text-white">
        <Hero />
        <Features />
        <HowItWorks />
        <PricingTeaser />
        <Faq />
        <FinalCta />
      </main>
      <Footer />
    </>
  );
}
