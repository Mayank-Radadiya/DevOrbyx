"use client";

import { useEffect, useRef, useState } from "react";
import { useInView, useReducedMotion } from "motion/react";
import { Surface } from "@/components/landing/surface";

/**
 * The figure each counter travels from.
 *
 * This used to be `Math.floor(Math.random() * 237) + 47`, which meant the
 * headline number was a different invented figure on every load — and differed
 * between server and client render, so the number a visitor actually read was
 * whichever one hydrated last. Fixed, so it is the same three times every
 * visit and hydrates clean.
 */
const FROM = 283;
const DURATION_MS = 1800;

interface Metric {
  n: string;
  label: string;
  suffix?: string;
  text: string;
}

const METRICS: Metric[] = [
  {
    n: "01",
    label: "Secrets Leaked",
    text: "Local PII scan before LLM egress",
  },
  {
    n: "02",
    label: "Unapproved Drift",
    suffix: "%",
    text: "Blast Radius + No-Go Zones enforced pre-dispatch",
  },
  {
    n: "03",
    label: "Cost Overruns",
    text: "Hard caps + auto-kill on every run",
  },
];

function CountDown({ suffix }: { suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const isInView = useInView(ref, { once: true, margin: "-10% 0px" });
  const reduced = useReducedMotion();
  const [value, setValue] = useState(reduced ? 0 : FROM);

  useEffect(() => {
    if (reduced) {
      setValue(0);
      return;
    }
    if (!isInView) return;

    let raf = 0;
    let start: number | undefined;
    const tick = (t: number) => {
      start ??= t;
      const p = Math.min((t - start) / DURATION_MS, 1);
      // easeOutExpo — the figure holds, then drops, rather than ticking linearly.
      const eased = p === 1 ? 1 : 1 - Math.pow(2, -10 * p);
      setValue(Math.round(FROM * (1 - eased)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isInView, reduced]);

  return (
    <span
      ref={ref}
      className="font-mono text-[2.5rem] font-semibold tracking-tight text-white tabular-nums transition-colors duration-500 group-hover/surface:text-signal-emerald sm:text-[3rem]"
    >
      {value}
      {suffix}
    </span>
  );
}

export function CredibilityBar() {
  return (
    <section className="wash-sunk border-y border-white/10 bg-ink-sunk">
      <div className="mx-auto max-w-7xl px-6 lg:px-12">
        <dl className="grid grid-cols-1 gap-px overflow-hidden bg-white/10 sm:grid-cols-3">
          {METRICS.map((m) => (
            <Surface
              key={m.n}
              signal="emerald"
              /*
                Not a click target, so it gets no hover rail. These cells are
                butt-jointed with `border-0` and `rounded-none` (the hairlines
                come from the parent's `gap-px` over `bg-white/10`), which used
                to leave the rail as a bare 1px line floating over a borderless
                box. The number going emerald on hover is the real affordance
                and it keys off `group/surface`, which is always present.
              */
              interactive={false}
              className="flex flex-col justify-center rounded-none border-0 bg-ink-sunk px-8 py-10"
            >
              <dt className="flex items-baseline gap-3 font-mono text-eyebrow tracking-[0.15em] text-white/40 uppercase">
                <span className="text-signal-emerald transition-colors duration-500 group-hover/surface:text-signal-emerald">
                  {m.n}
                </span>
                {m.label}
              </dt>
              <dd className="mt-3">
                <CountDown suffix={m.suffix} />
                <p className="mt-2 text-sm text-white/50">{m.text}</p>
              </dd>
            </Surface>
          ))}
        </dl>
      </div>
    </section>
  );
}
