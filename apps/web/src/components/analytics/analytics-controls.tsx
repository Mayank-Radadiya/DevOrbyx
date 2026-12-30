"use client";

import type { ReactNode } from "react";
import { AlertCircle, Calendar, RefreshCw } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

interface AnalyticsControlsProps {
  days: number;
  busy: boolean;
  context: string;
  refreshLabel: string;
  onRangeChange: (days: number) => void;
  children?: ReactNode;
}

const ranges = [7, 30, 90];

/** Presents the existing date range and refresh actions with a visible selection. */
export function AnalyticsControls({
  days,
  busy,
  context,
  refreshLabel,
  onRangeChange,
  children,
}: AnalyticsControlsProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Calendar aria-hidden="true" className="size-4 shrink-0" />
        {context}
      </p>
      <div className="flex flex-wrap items-center gap-2" data-testid="time-range-selector">
        <div role="group" aria-label="Date range" className="flex flex-wrap gap-1 rounded-lg bg-segmented-track p-1 tabular-nums">
          {ranges.map((range) => (
            <Button
              key={range}
              variant="ghost"
              className="min-h-(--target) aria-pressed:border-primary aria-pressed:bg-surface-raised aria-pressed:text-primary forced-colors:aria-pressed:border-[Highlight]"
              size="sm"
              onClick={() => onRangeChange(range)}
              disabled={busy}
              aria-pressed={days === range}
              data-testid={`time-range-btn-${range}`}
            >
              {`${range} Days`}
            </Button>
          ))}
        </div>
        {children}
        <Button
          variant="ghost"
          size="icon"
          className="min-h-(--target) min-w-(--target)"
          onClick={() => onRangeChange(days)}
          disabled={busy}
          title={refreshLabel}
          aria-label={refreshLabel}
        >
          <RefreshCw
            aria-hidden="true"
            className={busy ? "size-4 motion-safe:animate-spin" : "size-4"}
          />
        </Button>
      </div>
    </div>
  );
}

/** Announces a failed analytics request and offers its existing retry action. */
export function AnalyticsError({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry: () => void;
}) {
  return (
    <Alert variant="destructive">
      <AlertCircle aria-hidden="true" className="size-4" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 wrap-anywhere">
          <p className="font-semibold">{title}</p>
          <AlertDescription>{message}</AlertDescription>
        </div>
        <Button variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      </div>
    </Alert>
  );
}
