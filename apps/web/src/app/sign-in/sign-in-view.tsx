import type { ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { AlertCircle, ArrowLeft, Check, Loader2 } from "lucide-react";
import { ThemeToggle } from "@/components/motion/theme-toggle";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

const legalLinkClass =
  "rounded-sm font-medium text-text underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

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

export type AuthStatus = "idle" | "loading" | "success";

interface GitHubSignInActionProps {
  authStatus: AuthStatus;
  authError?: string | null;
  onSignIn?: () => void;
}

/** Displays the GitHub action, shortcut, and associated provider feedback. */
export function GitHubSignInAction({ authStatus, authError, onSignIn }: GitHubSignInActionProps) {
  const isBusy = authStatus === "loading" || authStatus === "success";

  return (
    <>
      {authError && (
        <Alert
          id="github-auth-error"
          variant="destructive"
          className="border-hairline bg-tint-danger"
        >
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
        onClick={onSignIn}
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
            className="ml-auto hidden rounded-sm border border-bg/40 px-1.5 py-0.5 text-meta sm:inline"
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

/** Reserves the provider action row while the sign-in parameters resolve. */
export function SignInLoading() {
  return (
    <p
      role="status"
      className="flex h-12 items-center gap-3 rounded-lg border border-hairline bg-surface px-4 text-ui text-text-muted"
    >
      <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
      Loading sign in…
    </p>
  );
}

/** Frames the provider action and legal links in the public sign-in view. */
export function SignInView({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg text-text">
      <a
        href="#sign-in-content"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-2 focus:z-[60] focus:rounded-lg focus:bg-bg focus:px-4 focus:py-2"
      >
        Skip to main content
      </a>
      <header className="border-b border-hairline">
        <div className="mx-auto flex max-w-[79rem] items-center justify-between px-4 py-2 sm:px-6 xl:px-8">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-ui font-medium text-text-muted hover:bg-surface-hover hover:text-text focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            Back to site
          </Link>
          <ThemeToggle
            className="size-11 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          />
        </div>
      </header>

      <div className="flex flex-1 items-center justify-center px-4 py-12 sm:px-6">
        <Card
          id="sign-in-content"
          tabIndex={-1}
          variant="outline"
          className="w-full max-w-md bg-panel p-6 sm:p-8"
        >
          <div className="flex items-center gap-2.5">
            <Image src="/icons/logo.svg" alt="" width={41} height={40} className="h-6 w-auto" priority />
            <span className="text-ui font-medium">DevOrbyx</span>
          </div>
          <h1 className="mt-6 text-display font-medium tracking-display">Welcome back</h1>
          <p className="mt-1 text-ui text-text-muted">Sign in to your DevOrbyx workspace</p>

          <div className="mt-6 space-y-4">{children}</div>

          <p className="mt-6 border-t border-hairline pt-4 text-caption text-text-muted">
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
