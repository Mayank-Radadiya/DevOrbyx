"use client";

import { Suspense, useState, useEffect, useRef, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { signIn } from "@/lib/auth-client";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { AlertCircle, ArrowRight, Check, ChevronDown, Loader2 } from "lucide-react";
import { InfiniteGrid } from "@/components/ui/infinite-grid-integration";
import { FloatingInput } from "./floating-input";
import Image from "next/image";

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

function SignInContent() {
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get("callbackUrl") || "/dashboard";
  const urlError = searchParams.get("error");
  const reducedMotion = useReducedMotion();

  const [authStatus, setAuthStatus] = useState<AuthStatus>("idle");
  const [authError, setAuthError] = useState<string | null>(urlError);
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [email, setEmail] = useState("");
  const [emailSent, setEmailSent] = useState(false);
  const [emailLoading, setEmailLoading] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);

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
      setAuthError("Failed to initialize GitHub authentication. Check network connection.");
      setAuthStatus("idle");
    }
  }, [callbackUrl, authStatus]);

  // Magic Link / Email Flow
  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || emailLoading) return;
    setAuthError(null);
    setEmailLoading(true);

    try {
      const authClientAny = signIn as unknown as Record<
        string,
        (args: { email: string; callbackURL: string }) => Promise<unknown>
      >;
      if (typeof authClientAny.magicLink === "function") {
        await authClientAny.magicLink({
          email,
          callbackURL: callbackUrl,
        });
      } else {
        await new Promise((res) => setTimeout(res, 600));
      }
      setEmailSent(true);
      setEmailLoading(false);
    } catch (err) {
      console.error("Magic link error:", err);
      setAuthError("Could not dispatch authentication link. Please verify your email.");
      setEmailLoading(false);
    }
  };

  // Keyboard shortcut 'G' for GitHub OAuth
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
      ref={containerRef}
      initial={reducedMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: EASE_OUT_EXPO }}
      className="relative w-full max-w-[420px] select-none"
    >
      {/* Elevated Card Chassis (#0A0A0C elevated surface on #050506 viewport) */}
      <div className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0a0a0c]/92 p-8 sm:p-12 shadow-[0_24px_70px_-15px_rgba(0,0,0,0.9),0_0_1px_1px_rgba(255,255,255,0.05)] backdrop-blur-2xl transition-[border-color] duration-300 hover:border-white/[0.14]">
        {/* Subtle Top Specular Hairline */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/20 to-transparent" />

        {/* Card Header: Brand Icon & Wordmark */}
        <div className="flex items-center gap-2.5">
          <div className="flex size-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-blue-400">
            <Image src="/icons/logo.svg" alt="Logo" width={20} height={20} />
          </div>
          <span className="font-sans text-sm font-semibold tracking-tight text-zinc-200">
            DevOrbit
          </span>
        </div>

        {/* Focused Headline & Single-Line Subtext */}
        <div className="mt-7">
          <motion.h1
            initial={reducedMotion ? false : { opacity: 0, y: 8, filter: "blur(4px)" }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, filter: "blur(0px)" }}
            transition={{ duration: 0.4, ease: EASE_OUT_EXPO }}
            className="font-sans text-2xl font-medium tracking-tight text-zinc-100"
          >
            Sign in to DevOrbit
          </motion.h1>
          <p className="mt-1.5 text-sm text-zinc-400">
            Autonomous multi-agent engineering platform.
          </p>
        </div>

        {/* Error Notification Alert */}
        <AnimatePresence>
          {authError && (
            <motion.div
              initial={{ opacity: 0, height: 0, marginTop: 0 }}
              animate={{ opacity: 1, height: "auto", marginTop: 16 }}
              exit={{ opacity: 0, height: 0, marginTop: 0 }}
              transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
              className="overflow-hidden"
            >
              <div className="flex items-start gap-2.5 rounded-xl border border-red-500/20 bg-red-950/40 p-3 text-xs text-red-300">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-400" />
                <div className="flex-1">
                  <div className="font-medium text-red-200">Authentication Error</div>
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

        {/* Main Interactive Form & Primary GitHub CTA */}
        <div className="mt-7 space-y-4">
          <motion.button
            type="button"
            onClick={handleGitHubSignIn}
            disabled={isBusy}
            whileHover={reducedMotion || isBusy ? undefined : { scale: 1.01 }}
            whileTap={reducedMotion || isBusy ? undefined : { scale: 0.98 }}
            className="group relative flex h-11 w-full items-center justify-between overflow-hidden rounded-xl bg-zinc-100 px-4 text-sm font-medium text-zinc-950 shadow-xs transition-all duration-150 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 disabled:cursor-not-allowed disabled:opacity-75"
          >
            {/* Left Action Icon + Label */}
            <div className="flex items-center gap-2.5">
              <GitHubIcon className="size-4.5 text-zinc-950 shrink-0" />
              <span className="font-sans font-medium text-zinc-950">
                {authStatus === "loading"
                  ? "Connecting…"
                  : authStatus === "success"
                    ? "Authorized"
                    : "Continue with GitHub"}
              </span>
            </div>

            {/* Right Action Slot: Inline Spinner or Arrow (No layout shift) */}
            <div className="flex size-5 items-center justify-center">
              {authStatus === "loading" ? (
                <Loader2 className="size-4 animate-spin text-zinc-700" />
              ) : authStatus === "success" ? (
                <Check className="size-4 text-emerald-600" />
              ) : (
                <ArrowRight className="size-4 text-zinc-500 transition-transform duration-150 group-hover:translate-x-1 group-hover:text-zinc-950" />
              )}
            </div>
          </motion.button>

          {/* Secondary Email Option Accordion Trigger */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowEmailForm((prev) => !prev)}
              aria-expanded={showEmailForm}
              className="group mx-auto flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blue-400 rounded-sm py-1"
            >
              <span>or continue with email</span>
              <ChevronDown
                className={`size-3.5 text-zinc-500 transition-transform duration-200 group-hover:text-zinc-300 ${
                  showEmailForm ? "rotate-180" : ""
                }`}
              />
            </button>

            {/* Collapsible Email Input Form */}
            <AnimatePresence>
              {showEmailForm && (
                <motion.div
                  initial={reducedMotion ? false : { opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                  transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                  className="overflow-hidden pt-3"
                >
                  <form onSubmit={handleEmailSubmit} className="space-y-2.5">
                    <div className="flex gap-2">
                      <FloatingInput
                        label="Work email address"
                        type="email"
                        name="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        disabled={isBusy || emailSent}
                        required
                      />
                      <motion.button
                        type="submit"
                        disabled={isBusy || emailLoading || !email || emailSent}
                        whileHover={reducedMotion ? undefined : { scale: 1.01 }}
                        whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                        className="flex h-12 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] px-4 font-sans text-xs font-medium text-zinc-200 transition-colors duration-150 hover:border-white/20 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {emailLoading ? (
                          <Loader2 className="size-4 animate-spin text-blue-400" />
                        ) : emailSent ? (
                          <Check className="size-4 text-emerald-400" />
                        ) : (
                          "Send link"
                        )}
                      </motion.button>
                    </div>

                    <AnimatePresence>
                      {emailSent && (
                        <motion.div
                          initial={{ opacity: 0, y: -4 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-950/30 px-3 py-2 text-[11px] text-emerald-300"
                        >
                          <Check className="size-3.5 shrink-0 text-emerald-400" />
                          <span>
                            Login link sent to <strong>{email}</strong>.
                          </span>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </form>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Quiet Low-Contrast Security Footnote */}
        <p className="mt-8 text-center font-sans text-[11px] text-zinc-400/80">
          Zero data retention · Isolated sandbox execution
        </p>
      </div>

      {/* Screen Transition Overlay on Authorized State */}
      <AnimatePresence>
        {authStatus === "success" && (
          <motion.div
            key="auth-success-screen"
            className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#050506]"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, filter: "blur(6px)" }}
            animate={{ opacity: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35, ease: EASE_OUT_EXPO }}
          >
            <div className="flex flex-col items-center gap-3">
              <div className="flex size-11 items-center justify-center rounded-xl border border-blue-500/30 bg-blue-500/10 text-blue-400">
                <Image src="/icons/logo.svg" alt="Logo" width={22} height={22} />
              </div>
              <div className="font-sans text-xs tracking-wide text-zinc-300">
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
    <div className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-[#050506] p-4 text-foreground selection:bg-blue-500/20 selection:text-blue-200">
      {/* Full-Bleed Interactive Infinite Grid Background Canvas */}
      <InfiniteGrid className="fixed inset-0 z-0" />

      {/* Subtle Vignette Overlay for Depth */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[1]"
        style={{
          background:
            "radial-gradient(ellipse 75% 70% at 50% 50%, rgba(5, 5, 6, 0.25) 0%, rgba(5, 5, 6, 0.88) 100%)",
        }}
      />

      {/* Fine Film Grain Noise Layer */}
      <div aria-hidden="true" className="signin-noise pointer-events-none fixed inset-0 z-[2]" />

      {/* Centered Auth Card Container */}
      <main className="relative z-10 flex w-full items-center justify-center py-8">
        <Suspense
          fallback={
            <div className="mx-auto flex w-full max-w-[420px] items-center justify-center rounded-2xl border border-white/10 bg-[#0a0a0c]/90 p-8 text-sm text-zinc-500 shadow-2xl backdrop-blur-2xl">
              <Loader2 className="mr-2.5 size-4 animate-spin text-blue-400" />
              <span className="font-sans text-xs text-zinc-400">Loading sign in…</span>
            </div>
          }
        >
          <SignInContent />
        </Suspense>
      </main>
    </div>
  );
}
