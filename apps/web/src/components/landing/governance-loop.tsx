"use client";

import { useEffect, useState } from "react";
import { motion } from "motion/react";
import {
  Webhook,
  FileCode,
  Shield,
  UserCheck,
  Container,
  GitCompare,
  GitPullRequest,
} from "lucide-react";

import { useSectionEnter } from "@/lib/hooks/use-section-enter";
import { cn } from "@/lib/utils";
import { SectionHeader } from "@/components/landing/section-header";

const STEPS = [
  { n: "01", label: "Trigger", detail: "Webhook or manual dispatch", icon: Webhook },
  {
    n: "02",
    label: "Draft Plan",
    detail: "Agent proposes changes + test strategy",
    icon: FileCode,
  },
  {
    n: "03",
    label: "Gate 1: Intent",
    detail: "Validates No-Go Zones + Blast Radius",
    icon: Shield,
    isGate: true,
  },
  { n: "04", label: "Approval", detail: "Human reviews, edits, or rejects", icon: UserCheck },
  { n: "05", label: "Sandbox Exec", detail: "Isolated MicroVM, strict limits", icon: Container },
  {
    n: "06",
    label: "Gate 2: Outcome",
    detail: "Validates diff matches approved scope",
    icon: GitCompare,
    isGate: true,
  },
  {
    n: "07",
    label: "PR Created",
    detail: "Branch pushed, PR opened for review",
    icon: GitPullRequest,
  },
];

/** One step of travel, and the dwell once the loop has run its full length. */
const TICK_MS = 900;
const HOLD_MS = 2000;

export function GovernanceLoop() {
  const {
    ref: gridRef,
    inView,
    reducedMotion: prefersReducedMotion,
    enter,
  } = useSectionEnter<HTMLDivElement>("sequence");

  /* Starts at -1 on both server and client — a branch on `prefersReducedMotion`
     here would hydrate differently, which is the mismatch this section used to
     work around with a random seed. Reduced motion is resolved at read time in
     `settled` instead, so the resting markup is identical either way. */
  const [activeStep, setActiveStep] = useState(-1);

  /* The sequence used to run once and stop: a local `step` counter walked
     forward, `clearInterval` fired at the end, and re-entering the section
     animated nothing. It now recycles — a loop that plays a single pass and
     goes dead is not a loop — and returns to -1 (empty rail) rather than
     snapping, so the reset reads as a sweep. */
  useEffect(() => {
    if (prefersReducedMotion || !inView) return;

    let timer: number;
    const advance = (step: number) => {
      setActiveStep(step);
      timer = window.setTimeout(
        () => advance(step >= STEPS.length - 1 ? -1 : step + 1),
        step >= STEPS.length - 1 ? HOLD_MS : TICK_MS
      );
    };

    timer = window.setTimeout(() => advance(0), TICK_MS);
    return () => window.clearTimeout(timer);
  }, [inView, prefersReducedMotion]);

  const settled = prefersReducedMotion ? STEPS.length - 1 : activeStep;
  const progress = (settled + 1) / STEPS.length;

  const nodeTone = (isGate: boolean | undefined, reached: boolean, current: boolean) =>
    cn(
      "z-10 flex size-7 items-center justify-center rounded-full border bg-ink-sunk transition-colors duration-500",
      isGate ? "border-signal-emerald/25" : "border-white/10",
      reached && (isGate ? "border-signal-emerald/60" : "border-signal-amber/50"),
      current &&
        (isGate
          ? "shadow-[0_0_18px_-2px_var(--signal-emerald)]"
          : "shadow-[0_0_18px_-2px_var(--signal-amber)]")
    );

  const iconTone = (isGate: boolean | undefined, reached: boolean) =>
    cn(
      "size-3.5 transition-colors duration-500",
      !reached && "text-white/40",
      reached && !isGate && "text-signal-amber",
      reached && isGate && "text-signal-emerald"
    );

  return (
    <section
      id="how-it-works"
      className="wash-sunk scroll-mt-28 border-y border-white/[0.04] bg-ink-sunk py-24 lg:py-32"
    >
      <div className="mx-auto max-w-7xl px-6 lg:px-12">
        <SectionHeader
          eyebrow="The governance loop"
          title={
            <>
              From issue to merge —{" "}
              <span className="font-serif font-normal italic text-white/70">
                governed at every gate.
              </span>
            </>
          }
        />

        <div ref={gridRef} className="mt-16 lg:mt-20">
          {/* Desktop: a single rail with seven nodes. The previous layout spent
              7x150px of fixed cards plus connectors in a 7xl container, which
              overflowed between lg and 2xl and was simply clipped by
              `overflow-hidden`. A grid tracks whatever width it is given. */}
          <div className="relative hidden lg:block">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 top-[14px] h-px bg-white/[0.08]"
            />
            <motion.div
              aria-hidden
              className="pointer-events-none absolute left-0 top-[14px] h-px origin-left bg-gradient-to-r from-white/25 via-amber-300/50 to-amber-300"
              initial={false}
              animate={{ scaleX: progress }}
              transition={{
                duration: prefersReducedMotion ? 0 : (TICK_MS * 0.9) / 1000,
                ease: "linear",
              }}
            />
            {settled >= 0 ? (
              <motion.span
                key={settled}
                aria-hidden
                className="rail-pulse pointer-events-none absolute top-[10px] size-2 rounded-full bg-amber-300"
                style={{ left: `${progress * 100}%` }}
              />
            ) : null}

            <ol className="grid grid-cols-7 gap-4">
              {STEPS.map((step, index) => {
                const reached = settled >= index;
                const current = settled === index;
                const StepIcon = step.icon;

                return (
                  <li key={step.n} className="flex flex-col">
                    <div className="flex h-7 items-center">
                      <motion.span
                        className={nodeTone(step.isGate, reached, current)}
                        {...enter(index)}
                      >
                        <StepIcon className={iconTone(step.isGate, reached)} />
                      </motion.span>
                    </div>
                    <motion.span
                      className={cn(
                        "mt-5 font-mono text-[10px] transition-colors duration-500",
                        step.isGate
                          ? reached
                            ? "text-signal-emerald/80"
                            : "text-white/25"
                          : reached
                            ? "text-signal-amber/80"
                            : "text-white/25"
                      )}
                      {...enter(index)}
                    >
                      {step.n}
                    </motion.span>
                    <motion.span
                      className="mt-1.5 text-caption font-medium leading-snug text-white/90"
                      {...enter(index)}
                    >
                      {step.label}
                    </motion.span>
                    <motion.p
                      className="mt-1 text-eyebrow leading-snug text-white/40"
                      {...enter(index)}
                    >
                      {step.detail}
                    </motion.p>
                  </li>
                );
              })}
            </ol>
          </div>

          {/* Mobile: the same rail turned on its side. One continuous track with
              a growing fill, rather than a connector div per item. */}
          <div className="relative pl-12 lg:hidden">
            <div
              aria-hidden
              className="pointer-events-none absolute bottom-2 left-[14px] top-[18px] w-px bg-white/[0.08]"
            />
            <motion.div
              aria-hidden
              className="pointer-events-none absolute left-[14px] top-[18px] w-px origin-top bg-gradient-to-b from-white/25 via-amber-300/50 to-amber-300"
              initial={false}
              animate={{ scaleY: progress }}
              transition={{
                duration: prefersReducedMotion ? 0 : (TICK_MS * 0.9) / 1000,
                ease: "linear",
              }}
            />

            <ol>
              {STEPS.map((step, index) => {
                const reached = settled >= index;
                const current = settled === index;
                const StepIcon = step.icon;

                return (
                  <li key={step.n} className="relative pb-8 last:pb-0">
                    <motion.span
                      className={cn("absolute top-1", nodeTone(step.isGate, reached, current))}
                      {...enter(index)}
                    >
                      <StepIcon className={iconTone(step.isGate, reached)} />
                    </motion.span>

                    <motion.div
                      className={cn(
                        "rounded-xl border p-5 transition-colors duration-500",
                        step.isGate
                          ? "border-signal-emerald/20 bg-signal-emerald/[0.03]"
                          : "border-white/[0.06] bg-white/[0.02]",
                        reached && !step.isGate && "border-signal-amber/25",
                        reached && step.isGate && "border-signal-emerald/50"
                      )}
                      {...enter(index)}
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className={cn(
                            "font-mono text-[10px] transition-colors duration-500",
                            step.isGate
                              ? reached
                                ? "text-signal-emerald/80"
                                : "text-white/25"
                              : reached
                                ? "text-signal-amber/80"
                                : "text-white/25"
                          )}
                        >
                          {step.n}
                        </span>
                        <span className="text-caption font-medium text-white/90">{step.label}</span>
                      </div>
                      <p className="mt-1.5 text-eyebrow leading-snug text-white/40">
                        {step.detail}
                      </p>
                    </motion.div>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}
