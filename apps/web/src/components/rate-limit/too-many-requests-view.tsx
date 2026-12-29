"use client";

import * as React from "react";
import Link from "next/link";
import { Clock, RefreshCw, LifeBuoy, ShieldAlert, ArrowLeft, CheckCircle2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader } from "@/components/ui/card";

export interface TooManyRequestsViewProps {
  initialRetryAfter?: number;
}

function formatSeconds(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins > 0) {
    return `${mins}m ${secs.toString().padStart(2, "0")}s`;
  }
  return `${secs}s`;
}

/** Displays the retry timer and keeps the original reload and support actions. */
export function TooManyRequestsView({ initialRetryAfter = 60 }: TooManyRequestsViewProps) {
  const [secondsLeft, setSecondsLeft] = React.useState<number>(() => {
    if (typeof window !== "undefined") {
      const searchParam = new URLSearchParams(window.location.search).get("retryAfter");
      if (searchParam) {
        const parsed = parseInt(searchParam, 10);
        if (!Number.isNaN(parsed) && parsed >= 0) return parsed;
      }
    }
    return Math.max(0, initialRetryAfter);
  });

  const [isRefreshing, setIsRefreshing] = React.useState(false);

  React.useEffect(() => {
    if (secondsLeft <= 0) return;

    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [secondsLeft]);

  const handleTryAgain = () => {
    setIsRefreshing(true);
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  const isReady = secondsLeft === 0;
  const maxSeconds = Math.max(initialRetryAfter, secondsLeft, 1);
  const progressPercent = Math.min(
    100,
    Math.max(0, ((maxSeconds - secondsLeft) / maxSeconds) * 100)
  );

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center px-4 py-12">
      <Card variant="outline" className="bg-panel">
        <CardHeader className="space-y-2 pb-4">
          <div className="flex size-10 items-center justify-center rounded-lg border border-hairline bg-tint-warning text-warning">
            <ShieldAlert className="size-5" aria-hidden="true" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="warning" className="px-2.5 py-0.5 text-xs font-semibold">
              HTTP 429
            </Badge>
            <Badge variant="outline" className="px-2.5 py-0.5 text-caption text-text-muted">
              Rate Limit Exceeded
            </Badge>
          </div>
          <h1 className="text-display font-medium tracking-display">Too Many Requests</h1>
          <CardDescription className="max-w-prose text-ui text-text-muted">
            You&apos;ve been making too many requests. Please slow down and try again in a few
            minutes.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Countdown & Status Banner */}
          {isReady ? (
            <Alert variant="success">
              <CheckCircle2 className="size-4 text-success" />
              <AlertTitle className="text-success font-medium">
                Cool-down period completed
              </AlertTitle>
              <AlertDescription className="text-muted-foreground text-xs">
                Your rate limit bucket has refilled. You can now safely retry your request.
              </AlertDescription>
            </Alert>
          ) : (
            <div className="space-y-3 rounded-lg border border-hairline bg-surface p-4">
              <div className="flex flex-wrap items-center gap-2 text-foreground font-medium">
                <Clock className="size-4 text-primary" aria-hidden="true" />
                <span>Retry available in:</span>
                <span className="font-mono text-lg font-bold text-primary">
                  {formatSeconds(secondsLeft)}
                </span>
              </div>

              {/* Progress bar */}
              <div
                className="h-2 w-full overflow-hidden rounded-full border border-border-control bg-panel"
                role="progressbar"
                aria-label="Time until rate limit resets"
                aria-valuenow={progressPercent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full origin-left bg-primary motion-safe:transition-transform motion-safe:duration-1000 motion-safe:ease-linear"
                  style={{ transform: `scaleX(${progressPercent / 100})` }}
                />
              </div>

              <p className="text-caption text-text-muted">
                Automatic rate limiting protects DevOrbyx against runaway scripts and high-frequency
                loops.
              </p>
            </div>
          )}

          {/* Tips / Guidance Box */}
          <div className="text-caption text-text-muted space-y-2 border-t border-hairline pt-4">
            <p className="font-medium text-foreground text-xs">Why did this happen?</p>
            <ul className="list-disc list-inside space-y-1 text-muted-foreground">
              <li>High-frequency API requests or rapid page refreshes</li>
              <li>Automated bots or multiple browser tabs making concurrent queries</li>
              <li>Performing high-compute actions (AI reviews, billing checkout) repeatedly</li>
            </ul>
          </div>
        </CardContent>

        <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-5">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={handleTryAgain}
              disabled={!isReady && isRefreshing}
              variant={isReady ? "default" : "secondary"}
              className="min-h-(--target)"
            >
              <RefreshCw
                className={`size-4 mr-1.5 ${isRefreshing ? "motion-safe:animate-spin" : ""}`}
                aria-hidden="true"
              />
              {isReady ? "Try Again Now" : "Retry Request"}
            </Button>

            <Button
              variant="outline"
              render={<Link href="/dashboard" />}
              className="min-h-(--target)"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              Dashboard
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2 justify-end">
            <Button
              variant="ghost"
              size="sm"
              render={
                <Link
                  href="mailto:support@devorbit.com?subject=Rate%20Limit%20False%20Positive"
                  target="_blank"
                  rel="noopener noreferrer"
                />
              }
              className="text-caption text-text-muted hover:text-foreground"
            >
              <LifeBuoy className="size-4" aria-hidden="true" />
              Contact Support
            </Button>
          </div>
        </CardFooter>
      </Card>
    </div>
  );
}
