"use client";

import * as React from "react";
import Link from "next/link";
import { Clock, RefreshCw, LifeBuoy, ShieldAlert, ArrowLeft, CheckCircle2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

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
      <Card className="border-border/60 shadow-lg">
        <CardHeader className="text-center pb-4">
          <div className="mx-auto mb-3 flex size-14 items-center justify-center rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-500">
            <ShieldAlert className="size-7" aria-hidden="true" />
          </div>
          <div className="flex items-center justify-center gap-2">
            <Badge variant="warning" className="px-2.5 py-0.5 text-xs font-semibold">
              HTTP 429
            </Badge>
            <Badge variant="outline" className="px-2.5 py-0.5 text-xs text-muted-foreground">
              Rate Limit Exceeded
            </Badge>
          </div>
          <CardTitle className="text-2xl font-bold tracking-tight text-foreground mt-2">
            Too Many Requests
          </CardTitle>
          <CardDescription className="text-muted-foreground text-sm max-w-md mx-auto">
            You&apos;ve been making too many requests. Please slow down and try again in a few
            minutes.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Countdown & Status Banner */}
          {isReady ? (
            <Alert variant="success" className="border-emerald-500/30 bg-emerald-500/10">
              <CheckCircle2 className="size-4 text-emerald-500" />
              <AlertTitle className="text-emerald-500 font-medium">
                Cool-down period completed
              </AlertTitle>
              <AlertDescription className="text-muted-foreground text-xs">
                Your rate limit bucket has refilled. You can now safely retry your request.
              </AlertDescription>
            </Alert>
          ) : (
            <div className="rounded-lg border border-border/60 bg-muted/40 p-4 text-center space-y-3">
              <div className="flex items-center justify-center gap-2 text-foreground font-medium">
                <Clock className="size-4 text-primary animate-pulse" aria-hidden="true" />
                <span>Retry available in:</span>
                <span className="font-mono text-lg font-bold text-primary">
                  {formatSeconds(secondsLeft)}
                </span>
              </div>

              {/* Progress bar */}
              <div
                className="h-2 w-full overflow-hidden rounded-full bg-secondary"
                role="progressbar"
                aria-valuenow={progressPercent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full bg-primary transition-all duration-1000 ease-linear"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>

              <p className="text-xs text-muted-foreground">
                Automatic rate limiting protects DevOrbyx against runaway scripts and high-frequency
                loops.
              </p>
            </div>
          )}

          {/* Tips / Guidance Box */}
          <div className="text-xs text-muted-foreground space-y-2 border-t border-border/40 pt-4">
            <p className="font-medium text-foreground text-xs">Why did this happen?</p>
            <ul className="list-disc list-inside space-y-1 text-muted-foreground">
              <li>High-frequency API requests or rapid page refreshes</li>
              <li>Automated bots or multiple browser tabs making concurrent queries</li>
              <li>Performing high-compute actions (AI reviews, billing checkout) repeatedly</li>
            </ul>
          </div>
        </CardContent>

        <CardFooter className="flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-border/40 pt-5">
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <Button
              onClick={handleTryAgain}
              disabled={!isReady && isRefreshing}
              variant={isReady ? "default" : "secondary"}
              className="w-full sm:w-auto"
            >
              <RefreshCw
                className={`size-4 mr-1.5 ${isRefreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              {isReady ? "Try Again Now" : "Retry Request"}
            </Button>

            <Button
              variant="outline"
              render={<Link href="/dashboard" />}
              className="w-full sm:w-auto"
            >
              <ArrowLeft className="size-4 mr-1.5" />
              Dashboard
            </Button>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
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
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              <LifeBuoy className="size-3.5 mr-1" />
              Contact Support
            </Button>
          </div>
        </CardFooter>
      </Card>
    </div>
  );
}
