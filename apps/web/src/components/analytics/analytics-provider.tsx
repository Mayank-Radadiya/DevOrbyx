"use client";

import { useEffect, useRef, Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import Script from "next/script";
import { analytics, isDashboardRoute } from "@/lib/analytics/client";

const ONBOARDING_COMPLETED_STORAGE_KEY = "devorbit_onboarding_completed";

function AnalyticsTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const lastPathRef = useRef<string | null>(null);

  // 1. Automatic Pageview Tracking & Dashboard Exclusion
  useEffect(() => {
    if (!pathname) return;

    // Track on initial mount or route change
    if (lastPathRef.current !== pathname) {
      lastPathRef.current = pathname;
      // analytics.page() enforces Dashboard Exclusion automatically
      analytics.page(pathname);
    }
  }, [pathname]);

  // 2. Onboarding Funnel Checkpoint: onboarding_completed upon landing on dashboard
  useEffect(() => {
    if (!pathname || !isDashboardRoute(pathname)) {
      return;
    }

    let shouldTrigger = false;
    let orgId: string | undefined;

    // Check query params (?onboarding=completed or ?completed=1)
    if (searchParams.get("onboarding") === "completed" || searchParams.get("completed") === "1") {
      shouldTrigger = true;
      orgId = searchParams.get("orgId") || undefined;
    }

    // Check sessionStorage flag set by the final onboarding step
    try {
      if (typeof window !== "undefined" && window.sessionStorage) {
        const stored = window.sessionStorage.getItem(ONBOARDING_COMPLETED_STORAGE_KEY);
        if (stored) {
          shouldTrigger = true;
          try {
            const parsed = JSON.parse(stored);
            if (parsed && typeof parsed === "object" && parsed.org_id) {
              orgId = parsed.org_id;
            }
          } catch {
            // Primitive string flag
          }
          // Consume immediately so it only fires once
          window.sessionStorage.removeItem(ONBOARDING_COMPLETED_STORAGE_KEY);
        }
      }
    } catch {
      // Storage access may be blocked; continue gracefully
    }

    if (shouldTrigger) {
      analytics.track("onboarding_completed", orgId ? { org_id: orgId } : {});
    }
  }, [pathname, searchParams]);

  // 3. Initialize analytics client on mount
  useEffect(() => {
    analytics.init();
  }, []);

  return null;
}

export function AnalyticsProvider() {
  const analyticsId = process.env.NEXT_PUBLIC_ANALYTICS_ID;
  const isEnabled = Boolean(analyticsId && analyticsId.trim().length > 0);

  return (
    <>
      <Suspense fallback={null}>
        <AnalyticsTracker />
      </Suspense>
      {isEnabled && (
        <Script
          id="devorbit-privacy-analytics"
          strategy="afterInteractive"
          src={`https://plausible.io/js/script.js`}
          data-domain={analyticsId}
          onError={() => {
            // Gracefully catch ad-blocker script drops
          }}
        />
      )}
    </>
  );
}

export default AnalyticsProvider;
