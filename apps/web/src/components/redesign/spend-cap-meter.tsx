import type { Ref } from "react";
import { cn } from "@/lib/utils";

export interface SpendCapMeterProps {
  spent: number;
  cap: number | null;
  label?: string;
  className?: string;
  fillRef?: Ref<HTMLSpanElement>;
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** Displays settled spend, the cap and the actual remaining amount or overage. */
export function SpendCapMeter({
  spent, cap, label = "Monthly cap", className, fillRef,
}: SpendCapMeterProps) {
  const hasCap = cap !== null && Number.isFinite(cap) && cap >= 0;
  const capReached = hasCap && spent >= cap;
  const fraction = hasCap && cap > 0 ? spent / cap : 0;
  const fill = capReached ? 1 : Math.max(0, Math.min(fraction, 1));
  const headroom = hasCap ? cap - spent : 0;
  const percentage = hasCap && cap > 0 ? Math.round(fraction * 100) : null;
  const detail = hasCap
    ? [
        percentage !== null ? `${percentage}% of monthly cap` : "Zero monthly cap",
        headroom < 0 ? `${usd.format(-headroom)} over cap` : `${usd.format(headroom)} remaining`,
      ].join(" · ")
    : "Monthly cap unavailable";
  const readout = hasCap ? `${usd.format(spent)} / ${usd.format(cap)}` : usd.format(spent);

  return (
    <div className={cn("grid min-w-0 gap-2 text-caption", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-text-muted">{label}</span>
        <strong className="font-medium tabular-nums">{readout}</strong>
      </div>
      {hasCap && (
        <div
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(fill * 100)}
          aria-valuetext={`${readout}. ${detail}`}
          className="relative me-px h-1.5 rounded-full bg-surface ring-1 ring-inset ring-border-control"
        >
          <span
            ref={fillRef}
            className={cn(
              "absolute inset-0 origin-left rounded-full forced-colors:bg-[Highlight]",
              capReached ? "bg-danger" : fraction >= 0.9 ? "bg-warning" : "bg-brand-blue"
            )}
            style={{ transform: `scaleX(${fill})` }}
          />
          <span aria-hidden="true" className="absolute -inset-y-0.5 end-0 w-px bg-text forced-colors:bg-[CanvasText]" />
        </div>
      )}
      <p className="text-meta text-text-muted tabular-nums">{detail}</p>
    </div>
  );
}
