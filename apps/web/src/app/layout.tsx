import type { ReactNode } from "react";
import type { Metadata } from "next";
import "./globals.css";
import { Geist, Instrument_Serif, Geist_Mono } from "next/font/google";
import { cn } from "@/lib/utils";
import Provider from "@/provider/provider";
import { CommandMenu } from "@/components/layout/command-menu";
import { CookieBanner } from "@/components/compliance/cookie-banner";
import { AnalyticsProvider } from "@/components/analytics/analytics-provider";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist-sans" });
const instrumentSerif = Instrument_Serif({
  weight: "400",
  style: ["normal", "italic"],
  subsets: ["latin"],
  variable: "--font-instrument-serif",
});
const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
});

const baseUrl =
  process.env.NEXT_PUBLIC_APP_URL ||
  (process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : process.env.NODE_ENV === "production"
      ? "https://app.devorbit.io"
      : "http://localhost:3000");

export const metadata: Metadata = {
  metadataBase: new URL(baseUrl),
  title: {
    default: "DevOrbyx — Autonomous AI Software Engineering Platform",
    template: "%s | DevOrbyx",
  },
  description:
    "Accelerate engineering velocity with autonomous AI pull request reviews, deterministic security guardrails, deep code analytics, and multi-agent developer workflows.",
  applicationName: "DevOrbyx",
  authors: [{ name: "DevOrbyx Team", url: baseUrl }],
  creator: "DevOrbyx",
  publisher: "DevOrbyx",
  keywords: [
    "AI Code Review",
    "Autonomous AI Agent",
    "Software Engineering Platform",
    "Pull Request Automation",
    "Security Guardrails",
    "GitHub App",
    "Developer Tools",
    "Engineering Analytics",
    "Code Quality",
    "DevOrbyx",
  ],
  openGraph: {
    type: "website",
    locale: "en_US",
    url: baseUrl,
    siteName: "DevOrbyx",
    title: "DevOrbyx — Autonomous AI Software Engineering Platform",
    description:
      "Accelerate engineering velocity with autonomous AI pull request reviews, deterministic security guardrails, deep code analytics, and multi-agent developer workflows.",
    images: [
      {
        url: "/images/hero-beams.jpg",
        width: 1200,
        height: 630,
        alt: "DevOrbyx — Autonomous AI Software Engineering Platform",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "DevOrbyx — Autonomous AI Software Engineering Platform",
    description:
      "Accelerate engineering velocity with autonomous AI pull request reviews, deterministic security guardrails, deep code analytics, and multi-agent developer workflows.",
    images: ["/images/hero-beams.jpg"],
    creator: "@devorbyx",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  icons: {
    icon: "/icons/logo.svg",
    shortcut: "/icons/logo.svg",
    apple: "/icons/logo.svg",
  },
};

/** Applies self-hosted interface and code fonts to every route. */
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={cn(
        "dark",
        "font-sans",
        geist.variable,
        instrumentSerif.variable,
        geistMono.variable
      )}
      suppressHydrationWarning
    >
      <body className="antialiased min-h-screen bg-background text-foreground">
        <Provider>
          <AnalyticsProvider />
          <CommandMenu />
          <main>{children}</main>
          <CookieBanner />
        </Provider>
      </body>
    </html>
  );
}
