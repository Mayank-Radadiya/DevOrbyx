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
      const homeEntry = sitemapEntries.find(
        (e) =>
          !e.url.includes("/pricing") &&
          !e.url.includes("/developers") &&
          !e.url.includes("/status") &&
          !e.url.includes("/sign-in") &&
          !e.url.includes("/legal")
      );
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
    it("renders the editorial platform hero with copy and CTAs", () => {
      const html = renderToString(React.createElement(HomePage));

      // StaggerLine emits one span per word — headline is per-word contiguous only.
      for (const w of ["AI", "agents", "write", "code."]) {
        expect(html).toContain(`>${w}</span>`);
      }
      expect(html).toContain("Your team writes the rules");
      // Period is a separate amber span, so it is not contiguous in SSR output.
      expect(html).toMatch(/not-italic">\.<\/span>/);
      expect(html).toContain("Now in early access");
      expect(html).toContain("Start building");
      expect(html).toContain("Watch the governance loop");
      expect(html).toContain('href="/sign-in"');
      expect(html).toContain('href="/developers"');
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
});
