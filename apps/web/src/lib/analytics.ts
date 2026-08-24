/**
 * Frontend Analytics & GDPR Compliance Utility
 *
 * Implements "Privacy by Default" under GDPR / CCPA.
 * Tracking scripts and third-party analytics remain strictly dormant
 * unless explicit consent ("accepted") is provided by the user.
 */

export const COOKIE_CONSENT_KEY = "devorbit_cookie_consent";

export type CookieConsentStatus = "accepted" | "rejected" | null;

export interface AnalyticsEvent {
  eventName: string;
  properties?: Record<string, unknown>;
  timestamp: number;
}

let isInitialized = false;
const eventQueue: AnalyticsEvent[] = [];
const dispatchedEvents: AnalyticsEvent[] = [];

/**
 * Returns a read-only list of dispatched telemetry events (useful for verification/tests).
 */
export function getDispatchedEvents(): readonly AnalyticsEvent[] {
  return [...dispatchedEvents];
}

/**
 * Clears the record of dispatched telemetry events.
 */
export function clearDispatchedEvents(): void {
  dispatchedEvents.length = 0;
}

/**
 * Safely retrieves the browser or mocked localStorage.
 */
function getStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== "undefined" && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Retrieves the current cookie consent status from localStorage or document cookie.
 * Returns 'accepted', 'rejected', or null if no choice has been made yet.
 */
export function getCookieConsent(): CookieConsentStatus {
  const storage = getStorage();
  if (storage) {
    try {
      const stored = storage.getItem(COOKIE_CONSENT_KEY);
      if (stored === "accepted" || stored === "rejected") {
        return stored;
      }
    } catch {
      // Ignore storage access errors
    }
  }

  // Fallback check from document.cookie
  if (typeof document !== "undefined" && document.cookie) {
    try {
      const match = document.cookie.match(new RegExp(`(?:^|; )${COOKIE_CONSENT_KEY}=([^;]*)`));
      const cookieValue = match ? decodeURIComponent(match[1]) : null;
      if (cookieValue === "accepted" || cookieValue === "rejected") {
        return cookieValue;
      }
    } catch {
      // Ignore cookie access errors
    }
  }

  return null;
}

/**
 * Stores the user's consent choice and initializes or disables analytics accordingly.
 */
export function setCookieConsent(status: "accepted" | "rejected"): void {
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(COOKIE_CONSENT_KEY, status);
    } catch {
      // Storage access might be restricted; continue gracefully
    }
  }

  // Also persist as a cookie for 1 year so server/edge middleware can inspect if needed
  if (typeof document !== "undefined") {
    try {
      document.cookie = `${COOKIE_CONSENT_KEY}=${status}; path=/; max-age=31536000; SameSite=Lax`;
    } catch {
      // Ignore cookie errors
    }
  }

  // Notify any active listeners/components in the browser
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent("devorbit-cookie-consent-change", { detail: { status } }));
  } else if (typeof globalThis !== "undefined" && typeof globalThis.dispatchEvent === "function") {
    try {
      globalThis.dispatchEvent(
        new CustomEvent("devorbit-cookie-consent-change", { detail: { status } })
      );
    } catch {
      // Ignore event dispatch errors in headless test env
    }
  }

  if (status === "accepted") {
    initAnalytics();
  } else {
    optOutAnalytics();
  }
}

/**
 * Clears saved consent state (useful for testing or explicit settings reset).
 */
export function resetCookieConsent(): void {
  const storage = getStorage();
  if (storage) {
    try {
      storage.removeItem(COOKIE_CONSENT_KEY);
    } catch {
      // Ignore
    }
  }

  if (typeof document !== "undefined") {
    try {
      document.cookie = `${COOKIE_CONSENT_KEY}=; path=/; max-age=0; SameSite=Lax`;
    } catch {
      // Ignore
    }
  }

  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(
      new CustomEvent("devorbit-cookie-consent-change", { detail: { status: null } })
    );
  }

  optOutAnalytics();
  clearDispatchedEvents();
}

/**
 * Initializes the frontend analytics provider (e.g. PostHog, Mixpanel, Segment).
 *
 * GUARANTEE: This is a no-op unless getCookieConsent() === "accepted".
 */
export function initAnalytics(): void {
  const consent = getCookieConsent();

  // Privacy by Default: strictly forbid initialization without explicit opt-in
  if (consent !== "accepted") {
    return;
  }

  if (isInitialized) {
    return;
  }

  isInitialized = true;

  // Flush any events that were queued during this session
  while (eventQueue.length > 0) {
    const item = eventQueue.shift();
    if (item) {
      sendToAnalyticsProvider(item.eventName, item.properties);
    }
  }
}

/**
 * Actively tears down and disables analytics.
 */
export function optOutAnalytics(): void {
  isInitialized = false;
  eventQueue.length = 0;
  clearDispatchedEvents();
}

/**
 * Returns true if analytics has been initialized and user has consented.
 */
export function isAnalyticsEnabled(): boolean {
  return isInitialized && getCookieConsent() === "accepted";
}

/**
 * Tracks a frontend product analytics event.
 *
 * Privacy Rule: If consent is missing or rejected, this function silently discards
 * the event without making any network requests or setting tracking cookies.
 */
export function trackEvent(eventName: string, properties?: Record<string, unknown>): void {
  const consent = getCookieConsent();

  if (consent !== "accepted") {
    // Discard event under GDPR opt-in rules
    return;
  }

  if (!isInitialized) {
    initAnalytics();
  }

  if (isInitialized) {
    sendToAnalyticsProvider(eventName, properties);
  }
}

/**
 * Internal mock wrapper dispatching telemetry to the chosen analytics SDK.
 */
function sendToAnalyticsProvider(eventName: string, properties?: Record<string, unknown>): void {
  dispatchedEvents.push({
    eventName,
    properties,
    timestamp: Date.now(),
  });

  if (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test") {
    console.debug(`[Analytics Event: ${eventName}]`, properties ?? {});
  }
  // Production integration placeholder (e.g. window.posthog?.capture(eventName, properties))
}
