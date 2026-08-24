"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Cookie, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getCookieConsent, setCookieConsent, type CookieConsentStatus } from "@/lib/analytics";

export function CookieBanner() {
  const [mounted, setMounted] = useState(false);
  const [consentStatus, setConsentStatus] = useState<CookieConsentStatus>("accepted");
  const [, startTransition] = useTransition();

  useEffect(() => {
    // Only access browser storage after client mounting to avoid SSR hydration mismatches
    const current = getCookieConsent();
    setConsentStatus(current);
    setMounted(true);

    const handleConsentChange = (e: Event) => {
      const customEvent = e as CustomEvent<{ status: CookieConsentStatus }>;
      setConsentStatus(customEvent.detail?.status ?? getCookieConsent());
    };

    window.addEventListener("devorbit-cookie-consent-change", handleConsentChange);
    return () => {
      window.removeEventListener("devorbit-cookie-consent-change", handleConsentChange);
    };
  }, []);

  // Do not render anything on server or if the user has already made a choice
  if (!mounted || consentStatus !== null) {
    return null;
  }

  const handleAccept = () => {
    startTransition(() => {
      setCookieConsent("accepted");
      setConsentStatus("accepted");
    });
  };

  const handleReject = () => {
    startTransition(() => {
      setCookieConsent("rejected");
      setConsentStatus("rejected");
    });
  };

  return (
    <aside
      role="region"
      aria-label="Cookie consent banner"
      data-testid="cookie-banner"
      className="fixed bottom-0 inset-x-0 z-50 p-3 sm:p-4 md:p-6 pointer-events-none transition-all duration-300 animate-in fade-in slide-in-from-bottom-5"
    >
      <div className="mx-auto max-w-3xl pointer-events-auto">
        <div className="relative overflow-hidden rounded-2xl border border-border/80 bg-card/95 p-4 sm:p-5 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.3),0_0_1px_1px_rgba(255,255,255,0.05)] backdrop-blur-xl transition-all">
          {/* Subtle top glow highlight */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/30 to-transparent" />

          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            {/* Context & Description */}
            <div className="flex items-start gap-3.5">
              <div className="hidden sm:flex size-10 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-muted/50 text-primary shadow-xs">
                <Cookie className="size-5" />
              </div>

              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="flex size-2 rounded-full bg-primary animate-pulse" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Cookie &amp; Privacy Preferences
                  </h3>
                </div>

                <p className="text-xs sm:text-sm text-foreground/90 leading-relaxed max-w-xl">
                  We use cookies to improve your experience and analyze platform usage. You can
                  accept all cookies or reject non-essential tracking. Learn more in our{" "}
                  <Link
                    href="/legal/privacy"
                    className="font-medium text-primary underline underline-offset-4 decoration-primary/40 hover:decoration-primary transition-colors"
                  >
                    Privacy Policy
                  </Link>{" "}
                  and{" "}
                  <Link
                    href="/legal/terms"
                    className="font-medium text-primary underline underline-offset-4 decoration-primary/40 hover:decoration-primary transition-colors"
                  >
                    Terms of Service
                  </Link>
                  .
                </p>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-2.5 sm:shrink-0 sm:self-center">
              <Button
                variant="outline"
                size="sm"
                onClick={handleReject}
                data-testid="cookie-reject-btn"
                className="flex-1 sm:flex-none h-9 px-3.5 text-xs font-medium text-muted-foreground hover:text-foreground border-border/80"
              >
                Reject Non-Essential
              </Button>

              <Button
                variant="default"
                size="sm"
                onClick={handleAccept}
                data-testid="cookie-accept-btn"
                className="flex-1 sm:flex-none h-9 px-4 text-xs font-semibold gap-1.5 shadow-sm"
              >
                <ShieldCheck className="size-3.5" />
                <span>Accept All</span>
              </Button>

              <button
                type="button"
                onClick={handleReject}
                aria-label="Dismiss cookie banner"
                className="sm:hidden absolute top-3 right-3 p-1 text-muted-foreground hover:text-foreground transition-colors"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
