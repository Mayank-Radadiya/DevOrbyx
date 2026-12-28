"use client";

import { Suspense, useState, useId } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { motion, useReducedMotion } from "motion/react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  FileText,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { ThemeToggle } from "@/components/motion/theme-toggle";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { LEGAL_PATHS, getCurrentLegalVersion } from "@/lib/legal";
import { getLocalRedirectPath } from "@/lib/utils/url";

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

export function LegalConsentContent() {
  const searchParams = useSearchParams();
  const callbackUrl = getLocalRedirectPath(searchParams.get("callbackUrl")) ?? "/dashboard";
  const reducedMotion = useReducedMotion();

  const [tosAccepted, setTosAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const tosId = useId();
  const privacyId = useId();
  const currentVersion = getCurrentLegalVersion();

  const canSubmit = tosAccepted && privacyAccepted && !isSubmitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tosAccepted || !privacyAccepted) {
      setErrorMessage("You must accept both the Terms of Service and Privacy Policy to continue.");
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/users/me/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tosAccepted: true,
          privacyAccepted: true,
        }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Failed to record legal consent. Please try again.");
      }

      // Hard redirect to clear middleware barrier and re-evaluate session state
      window.location.href = callbackUrl;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "An unexpected error occurred.";
      setErrorMessage(msg);
      setIsSubmitting(false);
    }
  };

  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: EASE_OUT_EXPO }}
      className="relative w-full max-w-lg select-none"
    >
      <div className="relative overflow-hidden rounded-3xl border border-zinc-200/80 bg-white/95 p-8 sm:p-10 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.06),0_0_1px_1px_rgba(0,0,0,0.03)] backdrop-blur-2xl transition-all duration-300 dark:border-white/10 dark:bg-[#0a0b10]/95 dark:shadow-[0_24px_80px_-15px_rgba(0,0,0,0.95),0_0_1px_1px_rgba(255,255,255,0.06)]">
        {/* Specular Hairline Top Highlight */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-blue-500/25 to-transparent dark:via-blue-400/30" />

        {/* Header Badge */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 rounded-full border border-blue-500/20 bg-blue-500/10 px-3 py-1 text-xs font-medium text-blue-600 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-400">
            <ShieldCheck className="size-3.5" />
            <span>Compliance &amp; Governance</span>
          </div>
          <span className="rounded-md border border-zinc-200 bg-zinc-100 px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-600 dark:border-white/10 dark:bg-white/5 dark:text-zinc-400">
            {`Version ${currentVersion}`}
          </span>
        </div>

        {/* Title and Requirements Summary */}
        <div className="mt-6">
          <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            Terms of Service &amp; Privacy Policy
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
            To continue accessing your DevOrbyx dashboard and developer workspaces, enterprise
            compliance and data privacy regulations require explicit consent to our platform legal
            agreements.
          </p>
        </div>

        {/* Legal Document Links Preview Box */}
        <div className="mt-6 space-y-2.5 rounded-2xl border border-zinc-200/80 bg-zinc-50/80 p-4 dark:border-white/8 dark:bg-white/3">
          <div className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Review Documents
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Link
              href={LEGAL_PATHS.tos}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center justify-between rounded-xl border border-zinc-200 bg-white p-3 text-xs font-medium text-zinc-800 transition-colors hover:border-blue-500/40 hover:text-blue-600 dark:border-white/10 dark:bg-[#12141c] dark:text-zinc-200 dark:hover:border-blue-500/40 dark:hover:text-blue-400"
            >
              <div className="flex items-center gap-2">
                <FileText className="size-4 text-zinc-400 group-hover:text-blue-500" />
                <span>Terms of Service</span>
              </div>
              <ExternalLink className="size-3 text-zinc-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </Link>

            <Link
              href={LEGAL_PATHS.privacy}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center justify-between rounded-xl border border-zinc-200 bg-white p-3 text-xs font-medium text-zinc-800 transition-colors hover:border-blue-500/40 hover:text-blue-600 dark:border-white/10 dark:bg-[#12141c] dark:text-zinc-200 dark:hover:border-blue-500/40 dark:hover:text-blue-400"
            >
              <div className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-zinc-400 group-hover:text-blue-500" />
                <span>Privacy Policy</span>
              </div>
              <ExternalLink className="size-3 text-zinc-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </Link>
          </div>
        </div>

        {/* Error Alert */}
        {errorMessage && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-500/25 bg-red-50 p-3.5 text-xs text-red-700 dark:border-red-500/20 dark:bg-red-950/40 dark:text-red-300"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <p>{errorMessage}</p>
          </div>
        )}

        {/* Interactive Consent Form */}
        <form onSubmit={handleSubmit} className="mt-6 space-y-4" data-testid="legal-consent-form">
          <div className="space-y-3 rounded-2xl border border-zinc-200/80 bg-zinc-50/50 p-4 dark:border-white/8 dark:bg-white/2">
            <div className="flex items-start gap-3">
              <Checkbox
                id={tosId}
                checked={tosAccepted}
                onCheckedChange={setTosAccepted}
                disabled={isSubmitting}
                data-testid="consent-tos-checkbox"
              />
              <label
                htmlFor={tosId}
                className="cursor-pointer text-xs leading-relaxed text-zinc-700 dark:text-zinc-300"
              >
                I accept the{" "}
                <Link
                  href={LEGAL_PATHS.tos}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-blue-600 underline underline-offset-2 hover:text-blue-500 dark:text-blue-400"
                >
                  Terms of Service
                </Link>
                , including platform guardrails and acceptable use policies.
              </label>
            </div>

            <div className="flex items-start gap-3">
              <Checkbox
                id={privacyId}
                checked={privacyAccepted}
                onCheckedChange={setPrivacyAccepted}
                disabled={isSubmitting}
                data-testid="consent-privacy-checkbox"
              />
              <label
                htmlFor={privacyId}
                className="cursor-pointer text-xs leading-relaxed text-zinc-700 dark:text-zinc-300"
              >
                I accept the{" "}
                <Link
                  href={LEGAL_PATHS.privacy}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-blue-600 underline underline-offset-2 hover:text-blue-500 dark:text-blue-400"
                >
                  Privacy Policy
                </Link>
                , acknowledging how telemetry and repository metadata are handled.
              </label>
            </div>
          </div>

          <Button
            type="submit"
            disabled={!canSubmit}
            className="w-full h-11 text-sm font-semibold"
            data-testid="consent-submit-button"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" />
                Recording consent…
              </>
            ) : (
              <>
                Accept &amp; Continue
                <ArrowRight className="ml-2 size-4" />
              </>
            )}
          </Button>
        </form>

        {/* Footer Note */}
        <div className="mt-6 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="size-3.5 text-emerald-500" />
            <span>Audited &amp; Cryptographically Timestamped</span>
          </div>
          <Link
            href="/sign-in"
            className="text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200 underline"
          >
            Sign out
          </Link>
        </div>
      </div>
    </motion.div>
  );
}

export default function LegalConsentPage() {
  return (
    <div className="relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden bg-zinc-50 text-foreground selection:bg-blue-500/20 selection:text-blue-900 transition-colors duration-300 dark:bg-[#050506] dark:selection:text-blue-200 p-4">
      <header className="fixed inset-x-0 top-0 z-20 flex items-center justify-between p-6">
        <div className="flex items-center gap-2.5">
          <Image src="/icons/logo.svg" alt="DevOrbyx" width={24} height={24} />
          <span className="font-semibold text-sm tracking-tight text-zinc-900 dark:text-zinc-100">
            DevOrbyx
          </span>
        </div>
        <ThemeToggle
          className="flex size-9 items-center justify-center rounded-xl border border-zinc-200/80 bg-white/80 text-zinc-600 shadow-xs backdrop-blur-xl transition-all duration-200 hover:border-zinc-300 hover:bg-white hover:text-zinc-900 dark:border-white/8 dark:bg-[#0a0b10]/80 dark:text-zinc-400 dark:hover:border-white/20 dark:hover:bg-white/6 dark:hover:text-zinc-200"
          iconClassName="size-4"
        />
      </header>

      <main className="relative z-10 flex w-full items-center justify-center py-12">
        <Suspense
          fallback={
            <div className="flex items-center justify-center p-8">
              <Loader2 className="size-6 animate-spin text-blue-500" />
            </div>
          }
        >
          <LegalConsentContent />
        </Suspense>
      </main>
    </div>
  );
}
