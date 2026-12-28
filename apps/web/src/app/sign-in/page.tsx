"use client";

import { Suspense, useState, useEffect, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { signIn } from "@/lib/auth-client";
import { getSelfServePlanId } from "@/lib/billing/plans";
import { getLocalRedirectPath } from "@/lib/utils/url";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { AlertCircle, ArrowLeft, ArrowRight, Check, Loader2 } from "lucide-react";
import { InfiniteGrid } from "@/components/motion/infinite-grid-integration";
import { ThemeToggle } from "@/components/motion/theme-toggle";

/** Standard high-craft cubic-bezier ease curve */
const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

/**
 * Clean GitHub Icon SVG
 */
function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className || "size-4"}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
      />
    </svg>
  );
}

type AuthStatus = "idle" | "loading" | "success" | "error";

function getSignInCallbackUrl(value: string | null, requestedPlan: string | null): string {
  const path = getLocalRedirectPath(value) ?? "/dashboard";
  const callback = new URL(path, "https://redirect.invalid");
  const existingPlan = callback.searchParams.get("plan");
  const plan = getSelfServePlanId(requestedPlan) ?? getSelfServePlanId(existingPlan);

  if (!plan && existingPlan === null) return path;

  if (plan) {
    callback.searchParams.set("plan", plan);
  } else {
    callback.searchParams.delete("plan");
  }

  return callback.pathname + callback.search + callback.hash;
}

function SignInContent() {
  const searchParams = useSearchParams();
  const callbackUrl = getSignInCallbackUrl(
    searchParams.get("callbackUrl"),
    searchParams.get("plan")
  );
  const urlError = searchParams.get("error");
  const reducedMotion = useReducedMotion();

  const [authStatus, setAuthStatus] = useState<AuthStatus>("idle");
  const [authError, setAuthError] = useState<string | null>(urlError);

  // GitHub Social Authentication Flow
  const handleGitHubSignIn = useCallback(async () => {
    if (authStatus === "loading" || authStatus === "success") return;
    setAuthError(null);
    setAuthStatus("loading");

    try {
      await signIn.social({
        provider: "github",
        callbackURL: callbackUrl,
      });
      setTimeout(() => {
        setAuthStatus("success");
      }, 400);
    } catch (err) {
      console.error("Sign-in error:", err);
      setAuthError("Failed to initialize GitHub authentication. Check your network connection.");
      setAuthStatus("idle");
    }
  }, [callbackUrl, authStatus]);

  // Global Keyboard Shortcut: 'G' for instant GitHub sign-in
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "g" || e.key === "G") {
        e.preventDefault();
        handleGitHubSignIn();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleGitHubSignIn]);

  const isBusy = authStatus === "loading" || authStatus === "success";

  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: EASE_OUT_EXPO }}
      className="relative w-full max-w-105 select-none"
    >
      {/* Elevated Theme-Adaptive Card Chassis */}
      <div className="relative overflow-hidden rounded-3xl border border-zinc-200/80 bg-white/90 p-8 sm:p-10 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.06),0_0_1px_1px_rgba(0,0,0,0.03)] backdrop-blur-2xl transition-[border-color,background-color,box-shadow] duration-300 hover:border-zinc-300 dark:border-white/9 dark:bg-[#0a0b10]/95 dark:shadow-[0_24px_80px_-15px_rgba(0,0,0,0.95),0_0_1px_1px_rgba(255,255,255,0.06)] dark:hover:border-white/15">
        {/* Specular Hairline Top Highlight */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-blue-500/25 to-transparent dark:via-blue-400/30" />

        {/* Ambient Top Glow */}
        <div className="pointer-events-none absolute -top-12 left-1/2 size-36 -translate-x-1/2 rounded-full bg-blue-500/[0.07] blur-2xl dark:bg-blue-500/10" />

        {/* Centered DevOrbyx Logo Badge */}
        <div className="flex justify-center">
          <motion.div
            initial={reducedMotion ? false : { scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.35, ease: EASE_OUT_EXPO }}
            className="flex size-14 items-center justify-center rounded-2xl border border-zinc-200/80 bg-linear-to-b from-white to-zinc-100 shadow-[0_4px_12px_-2px_rgba(0,0,0,0.06),inset_0_1px_1px_0_rgba(255,255,255,1)] ring-1 ring-black/5 dark:border-white/12 dark:from-[#161926] dark:to-[#0e1019] dark:shadow-[0_8px_20px_-4px_rgba(0,0,0,0.6),inset_0_1px_1px_0_rgba(255,255,255,0.12)] dark:ring-white/5"
          >
            <Image
              src="/icons/logo.svg"
              alt="DevOrbyx Logo"
              width={28}
              height={28}
              priority
              className="drop-shadow-[0_2px_8px_rgba(77,133,255,0.45)]"
            />
          </motion.div>
        </div>

        {/* Title & Context Header */}
        <div className="mt-6 text-center">
          <motion.h1
            initial={reducedMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.05, ease: EASE_OUT_EXPO }}
            className="font-sans text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100"
          >
            Welcome back
          </motion.h1>
          <motion.p
            initial={reducedMotion ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.1, ease: EASE_OUT_EXPO }}
            className="mt-2 font-sans text-sm text-zinc-500 dark:text-zinc-400"
          >
            Sign in to your DevOrbyx workspace
          </motion.p>
        </div>

        {/* Error Notification Alert */}
        <AnimatePresence>
          {authError && (
            <motion.div
              initial={{ opacity: 0, height: 0, marginTop: 0 }}
              animate={{ opacity: 1, height: "auto", marginTop: 20 }}
              exit={{ opacity: 0, height: 0, marginTop: 0 }}
              transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
              className="overflow-hidden"
            >
              <div className="flex items-start gap-2.5 rounded-xl border border-red-500/25 bg-red-50 p-3.5 text-xs text-red-700 dark:border-red-500/20 dark:bg-red-950/40 dark:text-red-300">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-500 dark:text-red-400" />
                <div className="flex-1">
                  <div className="font-medium text-red-900 dark:text-red-200">
                    Authentication Alert
                  </div>
                  <p className="mt-0.5 leading-relaxed opacity-90">
                    {authError === "OAuthCallback" || authError === "Callback"
                      ? "GitHub authorization encountered an issue. Please try signing in again."
                      : authError}
                  </p>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Primary GitHub CTA Button */}
        <div className="mt-8">
          <motion.button
            type="button"
            onClick={handleGitHubSignIn}
            disabled={isBusy}
            whileHover={reducedMotion || isBusy ? undefined : { scale: 1.01 }}
            whileTap={reducedMotion || isBusy ? undefined : { scale: 0.985 }}
            className="group relative flex h-12 w-full items-center justify-between overflow-hidden rounded-xl bg-zinc-900 px-4 text-sm font-semibold text-white shadow-sm transition-all duration-150 hover:bg-zinc-800 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-75 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white dark:hover:shadow-md"
          >
            {/* Left Slot: GitHub Glyph & Label */}
            <div className="flex items-center gap-3">
              <GitHubIcon className="size-4 shrink-0 text-white dark:text-zinc-950" />
              <span className="font-sans font-medium text-white dark:text-zinc-950">
                {authStatus === "loading"
                  ? "Connecting to GitHub…"
                  : authStatus === "success"
                    ? "Authorized"
                    : "Continue with GitHub"}
              </span>
            </div>

            {/* Right Slot: Monospace kbd badge or status spinner */}
            <div className="flex size-6 items-center justify-center">
              {authStatus === "loading" ? (
                <Loader2 className="size-4 animate-spin text-zinc-300 dark:text-zinc-700" />
              ) : authStatus === "success" ? (
                <Check className="size-4 text-emerald-400 dark:text-emerald-600" />
              ) : (
                <div className="flex items-center gap-1.5">
                  <kbd className="hidden sm:inline-flex items-center justify-center rounded-md border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-300 shadow-xs dark:border-zinc-300 dark:bg-zinc-200/80 dark:text-zinc-700">
                    G
                  </kbd>
                  <ArrowRight className="size-4 text-zinc-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-white dark:text-zinc-500 dark:group-hover:text-zinc-950" />
                </div>
              )}
            </div>
          </motion.button>
        </div>

        {/* Multi-Agent Swarm Intelligence Status Strip */}
        <div className="mt-8 flex items-center justify-center gap-2 rounded-xl border border-zinc-200/60 bg-zinc-100/60 px-3 py-2 text-center dark:border-white/5 dark:bg-white/2">
          <span className="relative flex size-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" />
            <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
          </span>
          <span className="font-mono text-[11px] text-zinc-600 tracking-tight dark:text-zinc-400">
            Autonomous Multi-Agent Mesh · Systems Online
          </span>
        </div>
      </div>

      {/* Quiet Legal Footnote */}
      <p className="mt-6 text-center font-sans text-xs text-zinc-500 dark:text-zinc-400">
        By signing in, you agree to our{" "}
        <Link
          href="/legal/terms"
          className="text-zinc-700 underline underline-offset-4 decoration-zinc-300 transition-colors hover:text-zinc-950 hover:decoration-zinc-500 dark:text-zinc-300 dark:decoration-zinc-600 dark:hover:text-white dark:hover:decoration-zinc-300"
        >
          Terms of Service
        </Link>{" "}
        and{" "}
        <Link
          href="/legal/privacy"
          className="text-zinc-700 underline underline-offset-4 decoration-zinc-300 transition-colors hover:text-zinc-950 hover:decoration-zinc-500 dark:text-zinc-300 dark:decoration-zinc-600 dark:hover:text-white dark:hover:decoration-zinc-300"
        >
          Privacy Policy
        </Link>
        .
      </p>

      {/* Screen Transition Overlay on Authorized State */}
      <AnimatePresence>
        {authStatus === "success" && (
          <motion.div
            key="auth-success-screen"
            className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-zinc-50 dark:bg-[#050506]"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, filter: "blur(6px)" }}
            animate={{ opacity: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35, ease: EASE_OUT_EXPO }}
          >
            <div className="flex flex-col items-center gap-3">
              <div className="flex size-12 items-center justify-center rounded-2xl border border-blue-500/20 bg-blue-500/10 text-blue-600 shadow-[0_0_20px_rgba(77,133,255,0.2)] dark:border-blue-500/30 dark:text-blue-400 dark:shadow-[0_0_20px_rgba(77,133,255,0.25)]">
                <Image src="/icons/logo.svg" alt="DevOrbyx Logo" width={26} height={26} />
              </div>
              <div className="font-sans text-xs tracking-wide text-zinc-700 dark:text-zinc-300">
                Launching workspace…
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

export default function SignInPage() {
  return (
    <div className="relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden bg-zinc-50 text-foreground selection:bg-blue-500/20 selection:text-blue-900 transition-colors duration-300 dark:bg-[#050506] dark:selection:text-blue-200">
      {/* Full-Bleed Interactive Infinite Grid Background Canvas */}
      <InfiniteGrid className="fixed inset-0 z-0" />

      {/* Subtle Dynamic Vignette Overlay for Depth */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-1 bg-[radial-gradient(ellipse_80%_70%_at_50%_50%,rgba(248,249,250,0.4)_0%,rgba(228,231,236,0.92)_100%)] dark:bg-[radial-gradient(ellipse_80%_70%_at_50%_50%,rgba(5,5,6,0.25)_0%,rgba(5,5,6,0.92)_100%)]"
      />

      {/* Fine Film Grain Noise Layer */}
      <div
        aria-hidden="true"
        className="signin-noise pointer-events-none fixed inset-0 z-2 opacity-30 dark:opacity-70"
      />

      {/* Top Navigation Bar: Back to Site (Left) & Square Theme Toggle (Right) */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-center justify-between p-6">
        <Link
          href="/"
          className="pointer-events-auto group inline-flex items-center gap-2 rounded-full border border-zinc-200/80 bg-white/80 px-3.5 py-1.5 text-xs font-medium text-zinc-600 shadow-xs backdrop-blur-xl transition-all duration-200 hover:border-zinc-300 hover:bg-white hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-white/5 dark:bg-[#0a0b10]/80 dark:text-zinc-400 dark:hover:border-white/20 dark:hover:bg-white/6 dark:hover:text-zinc-200"
        >
          <ArrowLeft className="size-3.5 transition-transform duration-200 group-hover:-translate-x-0.5" />
          <span>Back to site</span>
        </Link>

        {/* Square Theme Toggle Button */}
        <div className="pointer-events-auto">
          <ThemeToggle
            className="flex size-9 items-center justify-center rounded-xl border border-zinc-200/80 bg-white/80 text-zinc-600 shadow-xs backdrop-blur-xl transition-all duration-200 hover:border-zinc-300 hover:bg-white hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-white/8 dark:bg-[#0a0b10]/80 dark:text-zinc-400 dark:hover:border-white/20 dark:hover:bg-white/6 dark:hover:text-zinc-200"
            iconClassName="size-4"
            start="top-right"
            variant="circle-blur"
          />
        </div>
      </header>

      {/* Centered Auth Card Container */}
      <main className="relative z-10 flex w-full items-center justify-center py-8">
        <Suspense
          fallback={
            <div className="mx-auto flex w-full max-w-105 items-center justify-center rounded-3xl border border-zinc-200/80 bg-white/90 p-10 text-sm text-zinc-500 shadow-2xl backdrop-blur-2xl dark:border-white/10 dark:bg-[#0a0b10]/90 dark:text-zinc-400">
              <Loader2 className="mr-2.5 size-4 animate-spin text-blue-500" />
              <span className="font-sans text-xs text-zinc-600 dark:text-zinc-400">
                Loading sign in…
              </span>
            </div>
          }
        >
          <SignInContent />
        </Suspense>
      </main>
    </div>
  );
}
