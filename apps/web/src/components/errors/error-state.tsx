"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const dashboardHref = "/dashboard";

interface ErrorStateProps {
  title?: string;
  description?: string;
  /** @deprecated Error identifiers are no longer rendered. */
  digest?: string;
  onRetry?: () => void;
  returnToDashboard?: boolean;
  standalone?: boolean;
  className?: string;
}

/** Shows safe recovery copy and actions within the current page landmark. */
export function ErrorState({
  title = "Something went wrong",
  description = "This page could not be loaded. Try again or return to the dashboard.",
  onRetry,
  returnToDashboard = true,
  standalone = false,
  className,
}: ErrorStateProps) {
  return (
    <div
      className={cn(
        "mx-auto grid w-full min-w-0 max-w-6xl content-start gap-5 bg-bg px-4 py-8 text-text sm:px-6 lg:px-8",
        className
      )}
    >
      <div className="space-y-2" role={onRetry ? "alert" : undefined}>
        <h1 className="text-title font-medium tracking-tight wrap-anywhere">{title}</h1>
        <p className="max-w-prose text-ui text-text-muted">{description}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {onRetry && (
          <Button className="min-h-(--target)" onClick={onRetry}>
            Try again
          </Button>
        )}
        {returnToDashboard && (
          <Button
            variant={onRetry ? "outline" : "default"}
            className="min-h-(--target)"
            render={
              <Link
                href={dashboardHref}
                prefetch={standalone ? false : undefined}
                onNavigate={
                  standalone
                    ? (event) => {
                        // Recover from a root layout failure with a fresh document.
                        event.preventDefault();
                        window.location.assign(dashboardHref);
                      }
                    : undefined
                }
              />
            }
          >
            Return to Dashboard
          </Button>
        )}
      </div>
    </div>
  );
}
