import type { Metadata } from "next";
import { Hero } from "@/components/landing/hero";
import { Nav } from "@/components/landing/nav";
import { Footer } from "@/components/landing/footer";

export const metadata: Metadata = {
  title: "DevOrbyx — Ship Software with Agents, Kept on Rails",
  description:
    "PR reviews, guardrails, and analytics — one platform for AI coding agents to do real engineering work.",
  openGraph: {
    title: "DevOrbyx — Ship Software with Agents, Kept on Rails",
    description:
      "PR reviews, guardrails, and analytics — one platform for AI coding agents to do real engineering work.",
    type: "website",
    siteName: "DevOrbyx",
  },
  twitter: {
    card: "summary_large_image",
    title: "DevOrbyx — Ship Software with Agents, Kept on Rails",
    description:
      "PR reviews, guardrails, and analytics — one platform for AI coding agents to do real engineering work.",
  },
};

export default function HomePage() {
  return (
    <>
      <Nav />
      <main className="bg-[#0d0b0f] text-white">
        <Hero />
      </main>
      <Footer />
    </>
  );
}
