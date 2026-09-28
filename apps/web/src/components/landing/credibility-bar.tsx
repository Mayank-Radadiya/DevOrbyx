"use client";

import { useState, useEffect, useRef } from "react";
import { useInView, useReducedMotion } from "motion/react";
import { Reveal } from "@/components/landing/reveal";

interface CountDownProps {
  target: number;
  suffix?: string;
}

function CountDown({ target, suffix = "" }: CountDownProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const isInView = useInView(ref, { once: true, margin: "-10% 0px" });
  const prefersReducedMotion = useReducedMotion();
  const [value, setValue] = useState(prefersReducedMotion ? target : 0);

  // Set initial random value only on mount to avoid hydration mismatch
  const [startValue, setStartValue] = useState(target);

  useEffect(() => {
    if (!prefersReducedMotion) {
      setStartValue(Math.floor(Math.random() * (283 - 47 + 1)) + 47);
    }
  }, [prefersReducedMotion]);

  useEffect(() => {
    if (prefersReducedMotion) return;

    // Set initial value to start value when not in view
    setValue(startValue);

    if (isInView && startValue > target) {
      let startTime: number;
      const duration = 1800; // 1.8s

      const animateCount = (timestamp: number) => {
        if (!startTime) startTime = timestamp;
        const progress = Math.min((timestamp - startTime) / duration, 1);

        // Easing function (easeOutExpo)
        const ease = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);

        const current = Math.floor(startValue - (startValue - target) * ease);
        setValue(current);

        if (progress < 1) {
          requestAnimationFrame(animateCount);
        } else {
          setValue(target);
        }
      };

      requestAnimationFrame(animateCount);
    }
  }, [isInView, target, startValue, prefersReducedMotion]);

  return (
    <span
      ref={ref}
      className="font-mono text-[2.5rem] sm:text-[3rem] font-semibold tracking-tight text-white tabular-nums"
    >
      {value}
      {suffix}
    </span>
  );
}

export function CredibilityBar() {
  return (
    <Reveal>
      <section className="bg-[#0d0b0f] border-y border-white/10">
        <div className="max-w-7xl mx-auto px-6 lg:px-12">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-white/10 overflow-hidden">
            {/* Metric 1 */}
            <div className="bg-[#0d0b0f] px-8 py-10 flex flex-col justify-center">
              <span className="font-mono text-[11px] tracking-[0.15em] uppercase text-emerald-400 mb-2">
                Secrets Leaked
              </span>
              <div>
                <CountDown target={0} />
              </div>
              <p className="text-sm text-white/50 mt-2">Local PII scan before LLM egress</p>
            </div>

            {/* Metric 2 */}
            <div className="bg-[#0d0b0f] px-8 py-10 flex flex-col justify-center">
              <span className="font-mono text-[11px] tracking-[0.15em] uppercase text-emerald-400 mb-2">
                Unapproved Drift
              </span>
              <div>
                <CountDown target={0} suffix="%" />
              </div>
              <p className="text-sm text-white/50 mt-2">
                Blast Radius + No-Go Zones enforced pre-dispatch
              </p>
            </div>

            {/* Metric 3 */}
            <div className="bg-[#0d0b0f] px-8 py-10 flex flex-col justify-center">
              <span className="font-mono text-[11px] tracking-[0.15em] uppercase text-emerald-400 mb-2">
                Cost Overruns
              </span>
              <div>
                <CountDown target={0} />
              </div>
              <p className="text-sm text-white/50 mt-2">Hard caps + auto-kill on every run</p>
            </div>
          </div>
        </div>
      </section>
    </Reveal>
  );
}
