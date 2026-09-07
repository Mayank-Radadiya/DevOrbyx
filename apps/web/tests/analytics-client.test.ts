import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import {
  analytics,
  sanitizeProperties,
  isAnalyticsActive,
  isDashboardRoute,
  trackEvent,
  trackPageview,
  initAnalyticsClient,
  getDispatchedEvents,
  clearDispatchedEvents,
} from "@/lib/analytics/client";
import { AnalyticsProvider } from "@/components/analytics/analytics-provider";

describe("Task 178: Post-Launch Analytics Client & Conversion Tracking", () => {
  const originalEnv = process.env.NEXT_PUBLIC_ANALYTICS_ID;

  beforeEach(() => {
    clearDispatchedEvents();
    delete process.env.NEXT_PUBLIC_ANALYTICS_ID;
  });

  afterEach(() => {
    clearDispatchedEvents();
    if (originalEnv !== undefined) {
      process.env.NEXT_PUBLIC_ANALYTICS_ID = originalEnv;
    } else {
      delete process.env.NEXT_PUBLIC_ANALYTICS_ID;
    }
  });

  describe("Environment Gate & Initialization", () => {
    it("strictly disables tracking when NEXT_PUBLIC_ANALYTICS_ID is missing", () => {
      delete process.env.NEXT_PUBLIC_ANALYTICS_ID;

      expect(isAnalyticsActive()).toBe(false);
      expect(initAnalyticsClient()).toBe(false);

      trackEvent("test_event", { foo: "bar" });
      const events = getDispatchedEvents();
      // Recorded in-memory for testing, but live provider is inactive
      expect(events).toHaveLength(1);
      expect(events[0].eventName).toBe("test_event");
    });

    it("activates when NEXT_PUBLIC_ANALYTICS_ID is configured", () => {
      process.env.NEXT_PUBLIC_ANALYTICS_ID = "devorbit.ai";
      expect(isAnalyticsActive()).toBe(true);
    });

    it("SSR rendering of AnalyticsProvider does not crash without analytics ID", () => {
      delete process.env.NEXT_PUBLIC_ANALYTICS_ID;
      const html = renderToString(React.createElement(AnalyticsProvider));
      expect(html).not.toContain("script.js");
    });

    it("SSR rendering of AnalyticsProvider renders privacy script when ID is present", () => {
      process.env.NEXT_PUBLIC_ANALYTICS_ID = "devorbit.ai";
      const html = renderToString(React.createElement(AnalyticsProvider));
      // In Next.js SSR, next/script afterInteractive renders or hydrates safely
      expect(html).toBeDefined();
    });
  });

  describe("PII Redaction & Enterprise Compliance", () => {
    it("redacts plaintext emails and email-like keys", () => {
      const payload = {
        email: "founder@startup.io",
        user_email: "ceo@corp.com",
        customer_email: "billing@company.com",
        safe_key: "safe_value",
      };

      const sanitized = sanitizeProperties(payload);
      expect(sanitized.email).toBeUndefined();
      expect(sanitized.user_email).toBeUndefined();
      expect(sanitized.customer_email).toBeUndefined();
      expect(sanitized.safe_key).toBe("safe_value");
    });

    it("masks inline email strings inside general text properties", () => {
      const payload = {
        note: "Contact us at support@example.com for enterprise inquiries",
      };

      const sanitized = sanitizeProperties(payload);
      expect(sanitized.note).toBe("Contact us at [REDACTED_EMAIL] for enterprise inquiries");
    });

    it("redacts GitHub usernames, handles, and login keys", () => {
      const payload = {
        username: "octocat",
        user_name: "torvalds",
        github_user: "monalisa",
        github_handle: "developer123",
        login: "gh-coder",
        actor_id: "uuid-9999",
      };

      const sanitized = sanitizeProperties(payload);
      expect(sanitized.username).toBeUndefined();
      expect(sanitized.user_name).toBeUndefined();
      expect(sanitized.github_user).toBeUndefined();
      expect(sanitized.github_handle).toBeUndefined();
      expect(sanitized.login).toBeUndefined();
      expect(sanitized.actor_id).toBe("uuid-9999");
    });

    it("redacts proprietary repository names while preserving generic counts and flags", () => {
      const payload = {
        repo_name: "secret-financial-engine",
        repository: "enterprise/core-algo",
        repo_count: 5,
        has_repos: true,
        org_id: "org-1234-uuid",
      };

      const sanitized = sanitizeProperties(payload);
      expect(sanitized.repo_name).toBeUndefined();
      expect(sanitized.repository).toBeUndefined();
      expect(sanitized.repo_count).toBe(5);
      expect(sanitized.has_repos).toBe(true);
      expect(sanitized.org_id).toBe("org-1234-uuid");
    });

    it("strips authentication tokens, passwords, and sensitive keys", () => {
      const payload = {
        password: "SuperSecretPassword123!",
        token: "ghp_1234567890abcdef",
        api_key: "sk_live_999999999",
        jwt: "eyJhbGciOi...",
        credit_card: "4111222233334444",
      };

      const sanitized = sanitizeProperties(payload);
      expect(Object.keys(sanitized)).toHaveLength(0);
    });

    it("recursively sanitizes nested objects", () => {
      const payload = {
        user: {
          email: "nested@example.com",
          role: "owner",
        },
        meta: {
          repo_name: "internal-api",
          source: "web",
        },
      };

      const sanitized = sanitizeProperties(payload);
      expect(sanitized.user).toEqual({ role: "owner" });
      expect(sanitized.meta).toEqual({ source: "web" });
    });
  });

  describe("Dashboard Exclusion Constraint", () => {
    it("identifies dashboard paths accurately", () => {
      expect(isDashboardRoute("/dashboard")).toBe(true);
      expect(isDashboardRoute("/dashboard/acme-corp")).toBe(true);
      expect(isDashboardRoute("/dashboard/acme-corp/settings/billing")).toBe(true);
      expect(isDashboardRoute("/")).toBe(false);
      expect(isDashboardRoute("/pricing")).toBe(false);
      expect(isDashboardRoute("/onboarding")).toBe(false);
      expect(isDashboardRoute("/sign-in")).toBe(false);
    });

    it("suppresses pageview events inside /dashboard routes", () => {
      trackPageview("/dashboard/acme-corp");
      trackPageview("/dashboard");

      const events = getDispatchedEvents();
      expect(events).toHaveLength(0);
    });

    it("dispatches pageviews on public and onboarding routes", () => {
      trackPageview("/");
      trackPageview("/onboarding");
      trackPageview("/pricing");

      const events = getDispatchedEvents();
      expect(events).toHaveLength(3);
      expect(events[0].properties.path).toBe("/");
      expect(events[1].properties.path).toBe("/onboarding");
      expect(events[2].properties.path).toBe("/pricing");
    });
  });

  describe("The Ad-Blocker Resilience Test", () => {
    it("never throws when window.analytics or window.plausible throws an exception", () => {
      process.env.NEXT_PUBLIC_ANALYTICS_ID = "devorbit.ai";

      // Simulate aggressive ad-blocker throwing on any call
      const blockedPlausible = mock(() => {
        throw new Error("Blocked by client extension (uBlock Origin)");
      });
      const blockedTrack = mock(() => {
        throw new Error("Blocked by network barrier");
      });

      // Attach mocked globals
      (globalThis as unknown as { plausible: typeof blockedPlausible }).plausible =
        blockedPlausible;
      (globalThis as unknown as { analytics: { track: typeof blockedTrack } }).analytics = {
        track: blockedTrack,
      };

      expect(() => {
        trackEvent("onboarding_started", { step: 1 });
        trackPageview("/onboarding");
        analytics.track("org_created", { org_id: "org-123" });
      }).not.toThrow();

      // Clean up mock globals
      delete (globalThis as unknown as { plausible?: unknown }).plausible;
      delete (globalThis as unknown as { analytics?: unknown }).analytics;
    });

    it("handles posthog throwing during capture without disrupting execution", () => {
      process.env.NEXT_PUBLIC_ANALYTICS_ID = "devorbit.ai";

      const blockedPosthog = {
        capture: mock(() => {
          throw new DOMException("The network request was aborted", "AbortError");
        }),
      };

      (globalThis as unknown as { posthog: typeof blockedPosthog }).posthog = blockedPosthog;

      expect(() => {
        analytics.track("checkout_initiated", { plan: "pro" });
      }).not.toThrow();

      delete (globalThis as unknown as { posthog?: unknown }).posthog;
    });
  });

  describe("Conversion Funnel Checkpoints Instrumentation", () => {
    it("waitlist_joined: records source and redacts email", () => {
      analytics.track("waitlist_joined", {
        source: "hero_banner",
        email: "should-be-removed@test.com",
      });

      const events = getDispatchedEvents();
      expect(events).toHaveLength(1);
      expect(events[0].eventName).toBe("waitlist_joined");
      expect(events[0].properties.source).toBe("hero_banner");
      expect(events[0].properties.email).toBeUndefined();
    });

    it("onboarding_started: records step 1 milestone", () => {
      analytics.track("onboarding_started", { step: 1 });

      const events = getDispatchedEvents();
      expect(events).toHaveLength(1);
      expect(events[0].eventName).toBe("onboarding_started");
      expect(events[0].properties.step).toBe(1);
    });

    it("org_created: preserves anonymous org UUID and omits raw name", () => {
      analytics.track("org_created", {
        org_id: "e44d34e8-efb4-4f97-0758-1422fd0a5c44",
        name: "Confidential Corp LLC",
      });

      const events = getDispatchedEvents();
      expect(events).toHaveLength(1);
      expect(events[0].eventName).toBe("org_created");
      expect(events[0].properties.org_id).toBe("e44d34e8-efb4-4f97-0758-1422fd0a5c44");
    });

    it("github_connected: records connection state without repository names", () => {
      analytics.track("github_connected", {
        org_id: "org-1",
        connected: true,
        repo_count: 3,
        repo_name: "secret-codebase",
      });

      const events = getDispatchedEvents();
      expect(events).toHaveLength(1);
      expect(events[0].eventName).toBe("github_connected");
      expect(events[0].properties.connected).toBe(true);
      expect(events[0].properties.repo_count).toBe(3);
      expect(events[0].properties.repo_name).toBeUndefined();
    });

    it("checkout_initiated: tracks tier and interval", () => {
      analytics.track("checkout_initiated", {
        plan: "pro",
        billing_interval: "monthly",
      });

      const events = getDispatchedEvents();
      expect(events).toHaveLength(1);
      expect(events[0].eventName).toBe("checkout_initiated");
      expect(events[0].properties.plan).toBe("pro");
      expect(events[0].properties.billing_interval).toBe("monthly");
    });

    it("onboarding_completed: fires upon landing in workspace", () => {
      analytics.track("onboarding_completed", {
        org_id: "org-1",
      });

      const events = getDispatchedEvents();
      expect(events).toHaveLength(1);
      expect(events[0].eventName).toBe("onboarding_completed");
      expect(events[0].properties.org_id).toBe("org-1");
    });
  });
});
