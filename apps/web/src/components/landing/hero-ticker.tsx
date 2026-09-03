"use client";

import { useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";

const TICKER_ITEMS = [
  "spend cap enforced",
  "no-go zone active",
  "diff quarantined",
  "blast radius: −91%",
  "agent role: reviewer",
  "secret access denied",
  "pr opened safely",
  "rate limit applied",
  "policy audit logged",
  "governance plane online",
];

function TickerTrack({ reverse = false }: { reverse?: boolean }) {
  const items = [...TICKER_ITEMS, ...TICKER_ITEMS]; // double for seamless loop
  return (
    <div
      className={cn(
        "flex shrink-0 items-center gap-8 whitespace-nowrap",
        reverse ? "animate-ticker-reverse" : "animate-ticker"
      )}
    >
      {items.map((item, i) => (
        <span key={i} className="flex items-center gap-3 font-mono text-[11px] text-white/20 uppercase tracking-widest">
          <span
            className={cn(
              "size-1 rounded-full",
              i % 3 === 0
                ? "bg-emerald-500/50"
                : i % 3 === 1
                  ? "bg-red-500/50"
                  : "bg-amber-500/40"
            )}
          />
          {item}
        </span>
      ))}
    </div>
  );
}

export function HeroTicker() {
  const reduce = useReducedMotion();

  return (
    <div
      aria-hidden
      className="relative flex overflow-hidden border-t border-white/[0.04] py-3 gap-8"
    >
      {/* Left + right fade masks */}
      <div className="pointer-events-none absolute inset-y-0 left-0 w-24 z-10 bg-gradient-to-r from-background to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-24 z-10 bg-gradient-to-l from-background to-transparent" />

      {reduce ? (
        // Static fallback for reduced motion
        <div className="flex items-center gap-8 px-8">
          {TICKER_ITEMS.map((item, i) => (
            <span key={i} className="font-mono text-[11px] text-white/15 uppercase tracking-widest">
              {item}
            </span>
          ))}
        </div>
      ) : (
        <>
          <TickerTrack />
          <TickerTrack />
        </>
      )}
    </div>
  );
}
