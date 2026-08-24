import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import {
  COOKIE_CONSENT_KEY,
  getCookieConsent,
  setCookieConsent,
  resetCookieConsent,
  initAnalytics,
  isAnalyticsEnabled,
  trackEvent,
  getDispatchedEvents,
  clearDispatchedEvents,
} from "@/lib/analytics";
import TermsOfServicePage from "@/app/legal/terms/page";
import PrivacyPolicyPage from "@/app/legal/privacy/page";
import { CookieBanner } from "@/components/compliance/cookie-banner";

// Mock localStorage for testing environment
class MockLocalStorage {
  private store: Record<string, string> = {};

  getItem(key: string): string | null {
    return this.store[key] ?? null;
  }

  setItem(key: string, value: string): void {
    this.store[key] = String(value);
  }

  removeItem(key: string): void {
    delete this.store[key];
  }

  clear(): void {
    this.store = {};
  }
}

describe("Task 109: GDPR Cookie Consent & Analytics Compliance", () => {
  const originalLocalStorage = globalThis.localStorage;
  let mockStorage: MockLocalStorage;

  beforeEach(() => {
    mockStorage = new MockLocalStorage();
    Object.defineProperty(globalThis, "localStorage", {
      value: mockStorage,
      writable: true,
      configurable: true,
    });
    // Reset global state
    resetCookieConsent();
    clearDispatchedEvents();
  });

  afterEach(() => {
    resetCookieConsent();
    clearDispatchedEvents();
    if (originalLocalStorage) {
      Object.defineProperty(globalThis, "localStorage", {
        value: originalLocalStorage,
        writable: true,
        configurable: true,
      });
    }
  });

  describe("Privacy by Default & Opt-In Strictness", () => {
    it("returns null consent status when no choice has been made (initial visit)", () => {
      expect(getCookieConsent()).toBeNull();
      expect(isAnalyticsEnabled()).toBe(false);
      expect(getDispatchedEvents()).toHaveLength(0);
    });

    it("The Opt-In Strictness Test: refuses to initialize analytics when consent is missing", () => {
      expect(getCookieConsent()).toBeNull();

      // Attempt manual init without consent
      initAnalytics();

      // Must remain strictly disabled under GDPR opt-in laws
      expect(isAnalyticsEnabled()).toBe(false);
      expect(getDispatchedEvents()).toHaveLength(0);
    });

    it("refuses to initialize analytics when consent is explicitly rejected", () => {
      setCookieConsent("rejected");

      expect(getCookieConsent()).toBe("rejected");
      expect(mockStorage.getItem(COOKIE_CONSENT_KEY)).toBe("rejected");

      // Attempt manual init
      initAnalytics();
      expect(isAnalyticsEnabled()).toBe(false);
      expect(getDispatchedEvents()).toHaveLength(0);
    });

    it("silently discards trackEvent calls when consent is not granted", () => {
      const consoleSpy = mock(() => {});
      const originalDebug = console.debug;
      console.debug = consoleSpy;

      try {
        // No consent
        trackEvent("landing_page_view", { source: "github" });
        expect(getDispatchedEvents()).toHaveLength(0);

        // Explicitly rejected
        setCookieConsent("rejected");
        trackEvent("feature_used", { feature: "ai_review" });
        expect(getDispatchedEvents()).toHaveLength(0);
      } finally {
        console.debug = originalDebug;
      }
    });

    it("initializes analytics and records events when user clicks 'Accept All'", () => {
      expect(getCookieConsent()).toBeNull();

      setCookieConsent("accepted");

      expect(getCookieConsent()).toBe("accepted");
      expect(mockStorage.getItem(COOKIE_CONSENT_KEY)).toBe("accepted");
      expect(isAnalyticsEnabled()).toBe(true);

      trackEvent("dashboard_view", { orgSlug: "acme-corp" });
      const dispatched = getDispatchedEvents();
      expect(dispatched).toHaveLength(1);
      expect(dispatched[0].eventName).toBe("dashboard_view");
      expect(dispatched[0].properties).toEqual({ orgSlug: "acme-corp" });
    });

    it("properly transitions from accepted to rejected (opt-out)", () => {
      setCookieConsent("accepted");
      expect(isAnalyticsEnabled()).toBe(true);

      setCookieConsent("rejected");
      expect(getCookieConsent()).toBe("rejected");
      expect(isAnalyticsEnabled()).toBe(false);

      // Subsequent tracking attempts must be ignored
      trackEvent("should_not_record", {});
      expect(getDispatchedEvents()).toHaveLength(0);
    });

    it("resetCookieConsent clears storage and tears down analytics", () => {
      setCookieConsent("accepted");
      expect(isAnalyticsEnabled()).toBe(true);

      resetCookieConsent();
      expect(getCookieConsent()).toBeNull();
      expect(mockStorage.getItem(COOKIE_CONSENT_KEY)).toBeNull();
      expect(isAnalyticsEnabled()).toBe(false);
    });

    it("falls back to document.cookie if available when localStorage is empty", () => {
      // Mock document.cookie
      const originalDocument = globalThis.document;
      const mockDoc: { cookie: string } = {
        cookie: "devorbit_cookie_consent=accepted; other_cookie=123",
      };

      Object.defineProperty(globalThis, "document", {
        value: mockDoc,
        writable: true,
        configurable: true,
      });

      try {
        // Storage is empty, cookie has "accepted"
        expect(mockStorage.getItem(COOKIE_CONSENT_KEY)).toBeNull();
        expect(getCookieConsent()).toBe("accepted");
      } finally {
        if (originalDocument) {
          Object.defineProperty(globalThis, "document", {
            value: originalDocument,
            writable: true,
            configurable: true,
          });
        }
      }
    });
  });

  describe("Cookie Banner Component Structure & Logic", () => {
    it("exports CookieBanner component as a valid React component", () => {
      expect(typeof CookieBanner).toBe("function");
      // Server-side render produces empty string (returns null to prevent hydration mismatch)
      const html = renderToString(React.createElement(CookieBanner));
      expect(html).toBe("");
    });
  });

  describe("Legal Static Pages Rendering", () => {
    it("renders Terms of Service page with required sections and metadata", () => {
      const html = renderToString(React.createElement(TermsOfServicePage));
      expect(html).toContain("Terms of Service");
      expect(html).toContain("1. Acceptance of Terms");
      expect(html).toContain("2. User Accounts &amp; Organization Access");
      expect(html).toContain("3. Intellectual Property &amp; AI Generation");
      expect(html).toContain("4. Acceptable Use Policy &amp; Guardrails");
      expect(html).toContain("5. Subscriptions, Usage Limits &amp; Billing");
      expect(html).toContain("6. Warranty Disclaimer &amp; Limitation of Liability");
      expect(html).toContain("7. Account Termination &amp; Suspension");
      expect(html).toContain("8. Changes to Terms");
      expect(html).toContain("9. Contact &amp; Governance");
      expect(html).toContain("/legal/privacy");
    });

    it("renders Privacy Policy page with GDPR/CCPA sections and metadata", () => {
      const html = renderToString(React.createElement(PrivacyPolicyPage));
      expect(html).toContain("Privacy Policy");
      expect(html).toContain("1. Overview &amp; Privacy by Default");
      expect(html).toContain("2. Information We Collect");
      expect(html).toContain("3. Cookie Consent &amp; Telemetry");
      expect(html).toContain("4. How We Use Information");
      expect(html).toContain("5. Third-Party Subprocessors");
      expect(html).toContain("6. GDPR &amp; CCPA User Rights");
      expect(html).toContain("7. Data Security &amp; Encryption");
      expect(html).toContain("8. Data Retention &amp; Deletion");
      expect(html).toContain("9. Data Protection Officer &amp; Contact");
      expect(html).toContain("/legal/terms");
      expect(html).toContain("devorbit_cookie_consent");
    });
  });
});
