"use client";

import { Suspense, useState, useEffect, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { signIn } from "@/lib/auth-client";
import { getSelfServePlanId } from "@/lib/billing/plans";
import { getLocalRedirectPath } from "@/lib/utils/url";
import { GitHubSignInAction, SignInLoading, SignInView, type AuthStatus } from "./sign-in-view";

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

  return (
    <GitHubSignInAction
      authStatus={authStatus}
      authError={authError}
      onSignIn={handleGitHubSignIn}
    />
  );
}

/** Presents the GitHub sign-in action and its legal links. */
export default function SignInPage() {
  return (
    <SignInView>
      <Suspense fallback={<SignInLoading />}>
        <SignInContent />
      </Suspense>
    </SignInView>
  );
}
