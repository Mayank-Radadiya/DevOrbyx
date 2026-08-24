import { describe, expect, it, spyOn, beforeEach, afterEach, mock } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import * as navigation from "next/navigation";

// Mock next/font/google before dynamic imports
mock.module("next/font/google", () => ({
  Geist: () => ({ variable: "font-sans", className: "font-sans" }),
  Instrument_Serif: () => ({ variable: "font-serif", className: "font-serif" }),
  JetBrains_Mono: () => ({ variable: "font-mono", className: "font-mono" }),
}));

import robots from "../src/app/robots";
import sitemap from "../src/app/sitemap";
import { metadata as pricingMetadata } from "../src/app/pricing/page";
import HomePage from "../src/app/page";
import PricingPage from "../src/app/pricing/page";
import { PricingView } from "../src/app/pricing/pricing-view";
import { MarketingHeader } from "../src/components/marketing/marketing-header";
import { MarketingFooter } from "../src/components/marketing/marketing-footer";
import * as authClient from "../src/lib/auth-client";
import { PLAN_LIMITS } from "../src/lib/billing/plans";

describe("Task 108: Public Landing Page, Pricing & SEO Metadata", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  beforeEach(() => {
    const routerSpy = spyOn(navigation, "useRouter").mockReturnValue({
      push: () => {},
      refresh: () => {},
      back: () => {},
      forward: () => {},
      replace: () => {},
      prefetch: () => {},
    } as unknown as ReturnType<typeof navigation.useRouter>);
    activeSpies.push(routerSpy);

    const pathnameSpy = spyOn(navigation, "usePathname").mockReturnValue("/");
    activeSpies.push(pathnameSpy);

    // Default mock for useSession (unauthenticated)
    const sessionSpy = spyOn(authClient, "useSession").mockReturnValue({
      data: null,
      isPending: false,
      error: null,
    } as unknown as ReturnType<typeof authClient.useSession>);
    activeSpies.push(sessionSpy);
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  describe("1. Search Engine Crawl Directives (robots.ts & sitemap.ts)", () => {
    it("The Indexing Protection Test: asserts robots.txt explicitly allows / and disallows /dashboard, /admin, /settings, /api", () => {
      const robotsConfig = robots();

      expect(robotsConfig).toBeDefined();
      expect(robotsConfig.rules).toBeDefined();

      const rules = Array.isArray(robotsConfig.rules) ? robotsConfig.rules[0] : robotsConfig.rules;
      expect(rules).toBeDefined();
      expect(rules?.userAgent).toBe("*");
      expect(rules?.allow).toBe("/");

      const disallowList = Array.isArray(rules?.disallow) ? rules?.disallow : [rules?.disallow];
      expect(disallowList).toContain("/dashboard");
      expect(disallowList).toContain("/dashboard/");
      expect(disallowList).toContain("/admin");
      expect(disallowList).toContain("/admin/");
      expect(disallowList).toContain("/settings");
      expect(disallowList).toContain("/settings/");
      expect(disallowList).toContain("/api");
      expect(disallowList).toContain("/api/");

      // Sitemap reference
      expect(robotsConfig.sitemap).toBeDefined();
      expect(String(robotsConfig.sitemap)).toContain("/sitemap.xml");
    });

    it("The Sitemap Coverage Test: dynamically generates sitemap.xml with home, pricing, developers API, and status routes", () => {
      const sitemapEntries = sitemap();

      expect(Array.isArray(sitemapEntries)).toBe(true);
      expect(sitemapEntries.length).toBeGreaterThanOrEqual(4);

      const urls = sitemapEntries.map((e) => e.url);

      // Verify key public surface routes are mapped
      expect(urls.some((u) => u.endsWith("/") || !u.includes("/pricing"))).toBe(true);
      expect(urls.some((u) => u.includes("/pricing"))).toBe(true);
      expect(urls.some((u) => u.includes("/developers/api"))).toBe(true);
      expect(urls.some((u) => u.includes("/status"))).toBe(true);
      expect(urls.some((u) => u.includes("/sign-in"))).toBe(true);

      // Verify priorities and change frequencies
<<<<<<< HEAD
      const homeEntry = sitemapEntries.find((e) => !e.url.includes("/pricing") && !e.url.includes("/developers") && !e.url.includes("/status") && !e.url.includes("/sign-in"));
=======
      const homeEntry = sitemapEntries.find(
        (e) =>
          !e.url.includes("/pricing") &&
          !e.url.includes("/developers") &&
          !e.url.includes("/status") &&
          !e.url.includes("/sign-in")
      );
>>>>>>> 403f1a1 (feat(compliance): implement legal pages & GDPR cookie consent UI (Task 109))
      expect(homeEntry?.priority).toBe(1.0);
      expect(homeEntry?.changeFrequency).toBe("daily");

      const pricingEntry = sitemapEntries.find((e) => e.url.includes("/pricing"));
      expect(pricingEntry?.priority).toBe(0.9);

      const devApiEntry = sitemapEntries.find((e) => e.url.includes("/developers/api"));
      expect(devApiEntry?.priority).toBe(0.8);
    });
  });

  describe("2. Global SEO & OpenGraph Metadata Configuration", () => {
    it("validates comprehensive root layout metadata (title template, description, keywords, OG, Twitter)", async () => {
      const { metadata: rootMetadata } = await import("../src/app/layout");

      expect(rootMetadata).toBeDefined();

      // Title & template
      const titleObj = rootMetadata.title as { default?: string; template?: string } | null;
      if (titleObj && typeof titleObj === "object") {
        expect(titleObj.default).toContain("DevOrbit");
        expect(titleObj.template).toBe("%s | DevOrbit");
      }

      // Descriptions & keywords
      expect(rootMetadata.description).toContain("autonomous AI");
      expect(rootMetadata.applicationName).toBe("DevOrbit");
      expect(Array.isArray(rootMetadata.keywords)).toBe(true);
      expect(rootMetadata.keywords).toContain("AI Code Review");
      expect(rootMetadata.keywords).toContain("Security Guardrails");

      // OpenGraph
      const og = rootMetadata.openGraph as Record<string, any> | undefined;
      expect(og).toBeDefined();
      expect(og?.title).toBeDefined();
      expect(og?.siteName).toBe("DevOrbit");
      expect(og?.type).toBe("website");

      // Twitter Cards
      const twitter = rootMetadata.twitter as Record<string, any> | undefined;
      expect(twitter).toBeDefined();
      expect(twitter?.card).toBe("summary_large_image");
      expect(twitter?.title).toBeDefined();

      // Robots
      expect(rootMetadata.robots).toBeDefined();
    });

    it("validates public pricing page SEO metadata", () => {
      expect(pricingMetadata).toBeDefined();
      expect(pricingMetadata.title).toContain("Pricing");
      expect(pricingMetadata.title).toContain("DevOrbit");
      expect(pricingMetadata.description).toContain("plan");
      expect(pricingMetadata.openGraph?.title).toContain("Pricing");
    });
  });

  describe("3. Public Landing Page (/)", () => {
    it("renders the public landing page with Hero headline, CTAs, and PR review mockup", () => {
      const html = renderToString(React.createElement(HomePage));

      // Brand & Hero
      expect(html).toContain("DevOrbit");
      expect(html).toContain("Autonomous AI Engineering");
      expect(html).toContain("Faster Reviews. Zero Breaches.");
      expect(html).toContain("Start Free with GitHub");
      expect(html).toContain("Explore API Docs");

      // Interactive PR review mockup
      expect(html).toContain("devorbit-agent-engine");
      expect(html).toContain("Secret Redaction");
      expect(html).toContain("OWASP Guardrails");
      expect(html).toContain("DevOrbit AI Bot");

      // Metrics & Guarantees
      expect(html).toContain("10x");
      expect(html).toContain("99.4%");
      expect(html).toContain("&lt;150ms");
      expect(html).toContain("Zero-Retention Code Privacy");
    });

    it("renders core features grid and architecture pipeline sections", () => {
      const html = renderToString(React.createElement(HomePage));

      // Core Features Grid
      expect(html).toContain("Autonomous AI PR Reviews");
      expect(html).toContain("Deterministic Security Guardrails");
      expect(html).toContain("Telemetry &amp; Engineering Velocity");
      expect(html).toContain("Project Brain &amp; Codebase RAG");
      expect(html).toContain("Multi-Agent Swarm Intelligence");
      expect(html).toContain("Enterprise Audit Logs &amp; PAT");

      // How it Works & Architecture
      expect(html).toContain("Connect GitHub Repositories");
      expect(html).toContain("Set Security Guardrails");
      expect(html).toContain("Ship with Full Confidence");
      expect(html).toContain("Temporal Orchestrator");
      expect(html).toContain("Live SSE Stream Relay");

      // Testimonials & Final CTA
      expect(html).toContain("Loved by Modern Engineering Teams");
      expect(html).toContain("Ready to Accelerate Your Engineering Workflow?");
    });
  });

  describe("4. Public Pricing Page (/pricing)", () => {
    it("renders the 3 pricing tiers (Free, Pro, Enterprise) consistent with PLAN_LIMITS", () => {
      const html = renderToString(React.createElement(PricingPage));

      // Page Title & Toggle
      expect(html).toContain("Simple Plans for Teams of Every Size");
      expect(html).toContain("Monthly Billing");
      expect(html).toContain("Annual Billing");
      expect(html).toContain("Save 20%");

      // Free Tier
      expect(html).toContain("Free");
      expect(html).toContain("$0");
      expect(html).toContain("active repository");
      expect(html).toContain(`${PLAN_LIMITS.free.maxRepos}`);
      expect(html).toContain(`${PLAN_LIMITS.free.maxPrReviews}`);
      expect(html).toContain(`${PLAN_LIMITS.free.maxChatQueries}`);

      // Pro Tier
      expect(html).toContain("Pro");
      expect(html).toContain("Most Popular");
      expect(html).toContain(`${PLAN_LIMITS.pro.maxRepos}`);
      expect(html).toContain(`${PLAN_LIMITS.pro.maxPrReviews}`);
      expect(html).toContain("2,000");
      expect(html).toContain("Start Pro Trial");

      // Enterprise Tier
      expect(html).toContain("Enterprise");
      expect(html).toContain("Unlimited");
      expect(html).toContain("Contact Enterprise Sales");

      // Comparison Table & FAQ
      expect(html).toContain("Compare Plan Features &amp; Quotas");
      expect(html).toContain("Frequently Asked Questions");
      expect(html).toContain("Do you train AI models on our proprietary code?");
    });

    it("verifies PricingView CTA destinations redirect to /sign-in with appropriate plan params", () => {
      const html = renderToString(React.createElement(PricingView));

      expect(html).toContain('href="/sign-in?plan=free"');
      expect(html).toContain('href="/sign-in?plan=pro"');
      expect(html).toContain("mailto:sales@devorbit.io");
    });
  });

  describe("5. Marketing Navigation & Footer Components", () => {
    it("renders MarketingHeader with public navigation links and sign-in CTA for guests", () => {
      const html = renderToString(React.createElement(MarketingHeader));

      expect(html).toContain("DevOrbit");
      expect(html).toContain('href="/#features"');
      expect(html).toContain('href="/#how-it-works"');
      expect(html).toContain('href="/pricing"');
      expect(html).toContain('href="/developers/api"');
      expect(html).toContain('href="/status"');
      expect(html).toContain("Sign In");
      expect(html).toContain("Get Started");
    });

    it("renders MarketingHeader with Dashboard CTA when user is authenticated", () => {
      // Mock authenticated session
      activeSpies.forEach((s) => s.mockRestore());
      activeSpies = [];

      spyOn(authClient, "useSession").mockReturnValue({
        data: {
          user: {
            id: "user-123",
            email: "alex@example.com",
            name: "Alex",
          },
          session: {
            id: "session-123",
            userId: "user-123",
            expiresAt: new Date(Date.now() + 3600000),
          },
        },
        isPending: false,
        error: null,
      } as unknown as ReturnType<typeof authClient.useSession>);

      const html = renderToString(React.createElement(MarketingHeader));

      expect(html).toContain("Dashboard");
      expect(html).toContain('href="/dashboard"');
      expect(html).not.toContain("Sign In");
    });

    it("renders MarketingFooter with product, developer docs, status indicator, and copyright", () => {
      const html = renderToString(React.createElement(MarketingFooter));

      expect(html).toContain("DevOrbit");
      expect(html).toContain("All Systems Operational");
      expect(html).toContain('href="/status"');
      expect(html).toContain('href="/developers/api"');
      expect(html).toContain('href="/openapi.yaml"');
      expect(html).toContain('href="/settings/tokens"');
      expect(html).toContain("Zero-Retention Code Privacy Guaranteed");
    });
  });
});
