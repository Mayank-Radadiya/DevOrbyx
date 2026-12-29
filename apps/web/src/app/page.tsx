import type { Metadata } from "next";
import { LandingView } from "@/components/landing/landing-view";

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
  return <LandingView />;
}
