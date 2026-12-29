import type { ReactNode } from "react";
import type { Metadata } from "next";
import "./globals.css";
import { Geist, Geist_Mono } from "next/font/google";
import { cn } from "@/lib/utils";
import Provider from "@/provider/provider";
import { CommandMenu } from "@/components/layout/command-menu";
import { CookieBanner } from "@/components/compliance/cookie-banner";
import { AnalyticsProvider } from "@/components/analytics/analytics-provider";

// next/font downloads both variable fonts at build time and self-hosts them with the app.
const geist = Geist({ subsets: ["latin"], variable: "--font-geist-sans" });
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

const title = "DevOrbyx — AI Agents Write Code. Your Team Writes the Rules.";
const description =
  "Control who can dispatch autonomous AI coding agents, what code they can touch and what they can spend.";

export const metadata: Metadata = {
  metadataBase: new URL(baseUrl),
  title: {
    default: title,
    template: "%s | DevOrbyx",
  },
  description,
  applicationName: "DevOrbyx",
  authors: [{ name: "DevOrbyx Team", url: baseUrl }],
  creator: "DevOrbyx",
  publisher: "DevOrbyx",
  keywords: [
    "AI Code Review",
    "AI Agent Governance",
    "AI Coding Agents",
    "Agent Spending Limits",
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
    title,
    description,
    images: [
      {
        url: "/images/hero-beams.jpg",
        width: 1200,
        height: 630,
        alt: title,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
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
      className={cn("dark", "font-sans", geist.variable, geistMono.variable)}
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
