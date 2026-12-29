"use client";

import { Suspense, useState, useEffect, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { signIn } from "@/lib/auth-client";
import { getSelfServePlanId } from "@/lib/billing/plans";
import { getLocalRedirectPath } from "@/lib/utils/url";
import { AlertCircle, ArrowLeft, Check, Loader2 } from "lucide-react";
import { ThemeToggle } from "@/components/motion/theme-toggle";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const legalLinkClass =
  "rounded-sm font-medium text-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

function GitHubIcon() {
  return (
    <svg className="size-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
      />
    </svg>
  );
}

type AuthStatus = "idle" | "loading" | "success";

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
    <>
      {authError && (
        <Alert id="github-auth-error" variant="destructive">
          <AlertCircle aria-hidden="true" className="size-4" />
          <p className="font-semibold">Authentication Alert</p>
          <AlertDescription className="mt-1 wrap-anywhere">
            {authError === "OAuthCallback" || authError === "Callback"
              ? "GitHub authorization encountered an issue. Please try signing in again."
              : authError}
          </AlertDescription>
        </Alert>
      )}

      <Button
        type="button"
        onClick={handleGitHubSignIn}
        disabled={isBusy}
        aria-describedby={authError ? "github-auth-error" : undefined}
        aria-keyshortcuts="G"
        className="h-12 w-full justify-start gap-3 px-4 sm:h-12"
      >
        <GitHubIcon />
        {authStatus === "loading"
          ? "Connecting to GitHub…"
          : authStatus === "success"
            ? "Authorized"
            : "Continue with GitHub"}
        {authStatus === "loading" ? (
          <Loader2 aria-hidden="true" className="ml-auto size-4 motion-safe:animate-spin" />
        ) : authStatus === "success" ? (
          <Check aria-hidden="true" className="ml-auto size-4" />
        ) : (
          <kbd
            aria-hidden="true"
            className="ml-auto hidden rounded-sm border border-current px-1.5 py-0.5 font-mono text-xs sm:inline"
          >
            G
          </kbd>
        )}
      </Button>
      <p role="status" className="sr-only">
        {authStatus === "loading" && "Connecting to GitHub…"}
        {authStatus === "success" && "Authorized. Launching workspace…"}
      </p>
    </>
  );
}

/** Presents the GitHub sign-in action and its legal links. */
export default function SignInPage() {
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="flex items-center justify-between border-b border-border px-4 py-3 sm:px-8">
        <Link href="/" className={cn(buttonVariants({ variant: "outline" }), "h-11 sm:h-11")}>
          <ArrowLeft aria-hidden="true" className="size-4" />
          Back to site
        </Link>
        <ThemeToggle
          className={cn(buttonVariants({ variant: "outline", size: "icon" }), "size-11 sm:size-11")}
          iconClassName="size-4"
          start="top-right"
          variant="circle-blur"
        />
      </header>

      <div className="flex flex-1 items-center justify-center px-4 py-12 sm:px-8">
        <Card className="w-full max-w-md p-6 sm:p-8">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-lg border border-border bg-background">
                <Image src="/icons/logo.svg" alt="" width={24} height={24} priority />
              </span>
              <span className="text-sm font-semibold">DevOrbyx</span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-[2rem]">Welcome back</h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Sign in to your DevOrbyx workspace
            </p>
          </div>

          <div className="mt-6 space-y-4">
            <Suspense
              fallback={
                <p
                  role="status"
                  className="flex h-12 items-center gap-3 rounded-lg border border-input px-4 text-sm text-muted-foreground"
                >
                  <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
                  Loading sign in…
                </p>
              }
            >
              <SignInContent />
            </Suspense>
          </div>

          <p className="mt-6 border-t border-border pt-4 text-sm leading-relaxed text-muted-foreground">
            By signing in, you agree to our{" "}
            <Link href="/legal/terms" className={legalLinkClass}>
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link href="/legal/privacy" className={legalLinkClass}>
              Privacy Policy
            </Link>
            .
          </p>
        </Card>
      </div>
    </div>
  );
}
