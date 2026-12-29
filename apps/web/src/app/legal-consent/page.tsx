"use client";

import { Suspense, useState, useId } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import {
  AlertCircle,
  ArrowRight,
  ExternalLink,
  FileText,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { ThemeToggle } from "@/components/motion/theme-toggle";
import { Checkbox } from "@/components/ui/checkbox";
import { Button, buttonVariants } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { LEGAL_PATHS, getCurrentLegalVersion } from "@/lib/legal";
import { getLocalRedirectPath } from "@/lib/utils/url";

const legalLinkClass =
  "rounded-sm font-medium text-foreground underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const agreementTextClass = "min-h-[3lh] text-sm leading-relaxed sm:min-h-[2lh]";

function LegalConsentForm() {
  const searchParams = useSearchParams();
  const callbackUrl = getLocalRedirectPath(searchParams.get("callbackUrl")) ?? "/dashboard";

  const [tosAccepted, setTosAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<{ kind: "validation" | "request"; message: string } | null>(
    null
  );

  const tosId = useId();
  const privacyId = useId();
  const errorId = useId();
  const invalid = error?.kind === "validation" && (!tosAccepted || !privacyAccepted);

  const canSubmit = tosAccepted && privacyAccepted && !isSubmitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tosAccepted || !privacyAccepted) {
      setError({
        kind: "validation",
        message: "You must accept both the Terms of Service and Privacy Policy to continue.",
      });
      return;
    }

    setError(null);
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
      setError({ kind: "request", message: msg });
      setIsSubmitting(false);
    }
  };

  return (
    <>
      {error && (
        <Alert id={errorId} variant="destructive" className="wrap-anywhere">
          <AlertCircle aria-hidden="true" className="size-4" />
          <p>{error.message}</p>
        </Alert>
      )}

      <form
        onSubmit={handleSubmit}
        aria-describedby={error?.kind === "request" ? errorId : undefined}
        className="space-y-4"
        data-testid="legal-consent-form"
      >
        <fieldset
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
          className="min-w-0"
        >
          <legend className="mb-3 text-sm font-semibold">Accept both agreements</legend>
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <Checkbox
                id={tosId}
                checked={tosAccepted}
                onCheckedChange={setTosAccepted}
                disabled={isSubmitting}
                aria-describedby={invalid && !tosAccepted ? errorId : undefined}
                className="mt-0.5"
                data-testid="consent-tos-checkbox"
              />
              <label htmlFor={tosId} className={cn(agreementTextClass, "cursor-pointer")}>
                I accept the{" "}
                <Link
                  href={LEGAL_PATHS.tos}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={legalLinkClass}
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
                aria-describedby={invalid && !privacyAccepted ? errorId : undefined}
                className="mt-0.5"
                data-testid="consent-privacy-checkbox"
              />
              <label htmlFor={privacyId} className={cn(agreementTextClass, "cursor-pointer")}>
                I accept the{" "}
                <Link
                  href={LEGAL_PATHS.privacy}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={legalLinkClass}
                >
                  Privacy Policy
                </Link>
                , acknowledging how telemetry and repository metadata are handled.
              </label>
            </div>
          </div>
        </fieldset>

        <Button
          type="submit"
          disabled={!canSubmit}
          className="h-12 w-full sm:h-12"
          data-testid="consent-submit-button"
        >
          {isSubmitting ? (
            <>
              <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
              Recording consent…
            </>
          ) : (
            <>
              Accept &amp; Continue
              <ArrowRight aria-hidden="true" className="size-4" />
            </>
          )}
        </Button>
      </form>
      <p role="status" className="sr-only">
        {isSubmitting && "Recording consent…"}
      </p>
    </>
  );
}

const legalDocuments = [
  { href: LEGAL_PATHS.tos, title: "Terms of Service", Icon: FileText },
  { href: LEGAL_PATHS.privacy, title: "Privacy Policy", Icon: ShieldCheck },
];

/** Presents the legal agreements and records both choices before continuing. */
export default function LegalConsentPage() {
  const currentVersion = getCurrentLegalVersion();

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="flex items-center justify-between border-b border-border px-4 py-3 sm:px-8">
        <div className="flex items-center gap-3 text-sm font-semibold">
          <Image src="/icons/logo.svg" alt="" width={41} height={40} className="h-auto w-6" />
          <span>DevOrbyx</span>
        </div>
        <ThemeToggle
          className={cn(buttonVariants({ variant: "outline", size: "icon" }), "size-11 sm:size-11")}
          iconClassName="size-4"
        />
      </header>

      <div className="flex flex-1 items-center justify-center px-4 py-8 sm:px-8 sm:py-12">
        <Card variant="outline" className="w-full max-w-xl space-y-6 bg-panel p-4 sm:p-8">
          <div className="space-y-3">
            <Badge variant="outline">{`Version ${currentVersion}`}</Badge>
            <h1 className="text-display font-medium tracking-display">
              Terms of Service &amp; Privacy Policy
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Review and accept both agreements to continue to your DevOrbyx workspace.
            </p>
          </div>

          <section aria-labelledby="review-documents" className="space-y-3">
            <h2 id="review-documents" className="text-sm font-semibold">
              Review documents
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {legalDocuments.map(({ href, title, Icon }) => (
                <Link
                  key={href}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    buttonVariants({ variant: "outline" }),
                    "h-11 min-w-0 justify-start sm:h-11"
                  )}
                >
                  <Icon aria-hidden="true" className="size-4" />
                  {title}
                  <ExternalLink aria-hidden="true" className="ml-auto size-3.5" />
                </Link>
              ))}
            </div>
          </section>

          <div className="space-y-4 border-t border-hairline pt-6">
            <Suspense
              fallback={
                <div>
                  <p role="status" className="mb-3 text-sm font-semibold">
                    Loading consent form…
                  </p>
                  <div aria-hidden="true" className="space-y-4">
                    <Skeleton
                      className={cn(agreementTextClass, "bg-background motion-reduce:animate-none")}
                    />
                    <Skeleton
                      className={cn(agreementTextClass, "bg-background motion-reduce:animate-none")}
                    />
                    <Skeleton className="h-12 border border-border bg-background motion-reduce:animate-none" />
                  </div>
                </div>
              }
            >
              <LegalConsentForm />
            </Suspense>
          </div>

          <p className="border-t border-hairline pt-4 text-sm">
            <Link href="/sign-in" className={legalLinkClass}>
              Sign out
            </Link>
          </p>
        </Card>
      </div>
    </div>
  );
}
