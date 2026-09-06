/**
 * Post-Launch Analytics Client & Conversion Tracking SDK (Task 178)
 *
 * Designed around Privacy by Default, Enterprise Compliance, and Resilience:
 * 1. Cookieless & Anonymized: Zero persistent tracking cookies; IP addresses are anonymized.
 * 2. Environment Gate: Strictly dormant unless process.env.NEXT_PUBLIC_ANALYTICS_ID is set.
 * 3. PII Redaction Engine: Automatically blocks/scrubs emails, GitHub handles, and repo names.
 * 4. Ad-Blocker Resilient: Fails completely silently if blocked by uBlock Origin/Brave/Pi-hole.
 * 5. Dashboard Route Exclusion: Automatically suppresses telemetry inside /dashboard to protect
 *    proprietary customer source code and configurations.
 */

export interface AnalyticsProperties {
  [key: string]: unknown;
}

export interface DispatchedEvent {
  eventName: string;
  properties: AnalyticsProperties;
  timestamp: number;
}

// Global in-memory log for local test verification and debugging
const dispatchedEvents: DispatchedEvent[] = [];

// Track initialization state
let isInitialized = false;

// Regex patterns for automated PII detection and redaction
const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/i;
const SENSITIVE_KEY_REGEX =
  /^(?:.*_)?(?:email|mail|password|secret|token|api_?key|auth|jwt|credit_?card|ssn)(?:_.*)?$/i;
const FORBIDDEN_IDENTIFIER_KEY_REGEX =
  /^(?:user_?name|github_?(?:user|handle|login)|login|repo(?:sitory)?(?:_name)?)$/i;

/**
 * Sanitizes event properties to enforce zero-PII guarantees.
 *
 * Rules:
 * - Plaintext emails, passwords, and tokens are completely stripped.
 * - Raw repository names and GitHub handles are removed.
 * - Anonymous counts (e.g. `repo_count: 1`) and UUID identifiers are preserved.
 * - String values matching email formats are masked.
 */
export function sanitizeProperties(props?: AnalyticsProperties): AnalyticsProperties {
  if (!props || typeof props !== "object" || Array.isArray(props)) {
    return {};
  }

  const clean: AnalyticsProperties = {};

  for (const [key, value] of Object.entries(props)) {
    // Drop sensitive keys (passwords, tokens, emails)
    if (SENSITIVE_KEY_REGEX.test(key)) {
      continue;
    }

    // Drop raw GitHub handles or repository names
    if (FORBIDDEN_IDENTIFIER_KEY_REGEX.test(key)) {
      continue;
    }

    // Recursively handle nested objects
    if (value && typeof value === "object" && !Array.isArray(value)) {
      clean[key] = sanitizeProperties(value as AnalyticsProperties);
      continue;
    }

    // Inspect strings for leaked email addresses
    if (typeof value === "string") {
      if (EMAIL_REGEX.test(value)) {
        // Redact any leaked inline email
        clean[key] = value.replace(EMAIL_REGEX, "[REDACTED_EMAIL]");
      } else {
        clean[key] = value;
      }
      continue;
    }

    // Pass through primitives (numbers, booleans, null)
    clean[key] = value;
  }

  return clean;
}

/**
 * Returns true if analytics is active and configured with a valid provider ID.
 */
export function isAnalyticsActive(): boolean {
  const analyticsId = process.env.NEXT_PUBLIC_ANALYTICS_ID;
  return Boolean(analyticsId && analyticsId.trim().length > 0);
}

/**
 * Checks whether the given pathname is within the protected dashboard boundary.
 *
 * Governance Constraint: Avoid aggressive tracking inside authenticated /dashboard
 * routes where proprietary customer configurations are displayed.
 */
export function isDashboardRoute(pathname: string): boolean {
  if (!pathname) return false;
  const normalized = pathname.toLowerCase();
  return normalized === "/dashboard" || normalized.startsWith("/dashboard/");
}

/**
 * Declares global window extensions for analytics providers without throwing.
 */
declare global {
  interface Window {
    analytics?: {
      track?: (event: string, properties?: Record<string, unknown>) => void;
      page?: (name?: string, properties?: Record<string, unknown>) => void;
      identify?: (id?: string, traits?: Record<string, unknown>) => void;
    };
    plausible?: (event: string, options?: { props?: Record<string, unknown> }) => void;
    posthog?: {
      capture?: (event: string, properties?: Record<string, unknown>) => void;
      init?: (apiKey: string, config?: Record<string, unknown>) => void;
    };
  }
}

/**
 * Initializes the analytics client with privacy-first configuration.
 * Strictly a no-op if NEXT_PUBLIC_ANALYTICS_ID is not configured.
 */
export function initAnalyticsClient(): boolean {
  if (typeof window === "undefined") {
    return false;
  }

  if (!isAnalyticsActive()) {
    return false;
  }

  if (isInitialized) {
    return true;
  }

  try {
    const analyticsId = process.env.NEXT_PUBLIC_ANALYTICS_ID!;

    // Ensure window.analytics fallback stub exists so third-party calls never throw
    if (!window.analytics) {
      window.analytics = {
        track: (event, props) => {
          if (event) analytics.track(event, props);
        },
        page: (name, props) => analytics.page(name, props),
        identify: (id, traits) => analytics.identify(id, traits),
      };
    }

    // If PostHog is loaded on the window, configure privacy-first cookieless settings:
    if (window.posthog && typeof window.posthog.init === "function") {
      window.posthog.init(analyticsId, {
        persistence: "memory", // Cookieless: zero local storage / cookies
        ip: false, // Anonymize IP addresses
        disable_session_recording: true, // Strictly disable session recordings
        autocapture: false, // Strictly disable automatic DOM autocapture
        capture_pageview: false, // Manually controlled to enforce dashboard exclusion
      });
    }

    isInitialized = true;
    return true;
  } catch (error) {
    // Graceful silent fallback for ad-blockers or network interruptions
    if (process.env.NODE_ENV === "development") {
      console.warn("[Analytics] Initialization gracefully suppressed:", error);
    }
    return false;
  }
}

/**
 * Safe event dispatch that handles third-party SDK failures and ad-blockers.
 */
export function trackEvent(eventName: string, rawProps?: AnalyticsProperties): void {
  try {
    const properties = sanitizeProperties(rawProps);

    // Record dispatched event in memory for debugging and test verification
    dispatchedEvents.push({
      eventName,
      properties,
      timestamp: Date.now(),
    });

    if (!isAnalyticsActive()) {
      return;
    }

    if (!isInitialized && typeof window !== "undefined") {
      initAnalyticsClient();
    }

    if (typeof window === "undefined") {
      return;
    }

    // 1. Dispatch to Plausible if available
    if (typeof window.plausible === "function") {
      try {
        window.plausible(eventName, { props: properties });
      } catch {
        // Ad-blocker silent catch
      }
    }

    // 2. Dispatch to PostHog if available
    if (window.posthog && typeof window.posthog.capture === "function") {
      try {
        window.posthog.capture(eventName, properties);
      } catch {
        // Ad-blocker silent catch
      }
    }

    // 3. Dispatch to standard window.analytics if distinct from this client
    if (
      window.analytics &&
      typeof window.analytics.track === "function" &&
      window.analytics.track !== analytics.track
    ) {
      try {
        window.analytics.track(eventName, properties);
      } catch {
        // Ad-blocker silent catch
      }
    }
  } catch {
    // Uncaught exception barrier: Never crash rendering tree or block onboarding
  }
}

/**
 * Tracks pageview transitions.
 *
 * Governance: Strictly skips tracking if navigating into /dashboard routes.
 */
export function trackPageview(pathname?: string, rawProps?: AnalyticsProperties): void {
  try {
    const currentPath =
      pathname || (typeof window !== "undefined" ? window.location.pathname : "/");

    // Enforce Dashboard Exclusion Constraint
    if (isDashboardRoute(currentPath)) {
      return;
    }

    const properties = sanitizeProperties({
      path: currentPath,
      ...rawProps,
    });

    trackEvent("pageview", properties);
  } catch {
    // Fails silently against ad-blockers
  }
}

/**
 * Safe identify helper for user association without storing PII.
 */
export function identifyUser(distinctId?: string, traits?: AnalyticsProperties): void {
  try {
    if (!isAnalyticsActive() || !distinctId) return;

    const safeTraits = sanitizeProperties(traits);

    if (
      window.analytics &&
      typeof window.analytics.identify === "function" &&
      window.analytics.identify !== analytics.identify
    ) {
      window.analytics.identify(distinctId, safeTraits);
    }
  } catch {
    // Ad-blocker safe
  }
}

/**
 * Test & verification utilities.
 */
export function getDispatchedEvents(): readonly DispatchedEvent[] {
  return [...dispatchedEvents];
}

export function clearDispatchedEvents(): void {
  dispatchedEvents.length = 0;
  isInitialized = false;
}

/**
 * Primary Analytics client object.
 */
export const analytics = {
  init: initAnalyticsClient,
  track: trackEvent,
  page: trackPageview,
  identify: identifyUser,
  isEnabled: isAnalyticsActive,
  getDispatchedEvents,
  clearDispatchedEvents,
};

export default analytics;
