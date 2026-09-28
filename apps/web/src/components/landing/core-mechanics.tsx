"use client";

import { useState, useEffect, useRef } from "react";
import { motion, useReducedMotion, useInView } from "motion/react";
import { Reveal } from "@/components/landing/reveal";
import { PolicyTerminal } from "@/components/landing/policy-terminal";
import { EASE_OUT, SPRING_LAYOUT } from "@/lib/ease";
import { cn } from "@/lib/utils";
import { AlertTriangle, CheckCircle } from "lucide-react";

const FILE_TREE = [
  { name: "src/auth/handler.ts", status: "indexed" },
  { name: ".env.production", status: "redacted" },
  { name: "src/api/routes.ts", status: "indexed" },
  { name: "config/secrets.yml", status: "redacted" },
  { name: "src/lib/db.ts", status: "indexed" },
];

const STEPS = ["PROPOSED", "APPROVED", "EXECUTING"];

export function CoreMechanics() {
  const prefersReducedMotion = useReducedMotion();

  // Card B: File Tree Animation
  const fileTreeRef = useRef<HTMLDivElement>(null);
  const fileTreeInView = useInView(fileTreeRef, { once: true, margin: "-100px" });

  // Card C: Blast Radius Animation
  const blastRadiusRef = useRef<HTMLDivElement>(null);
  const blastRadiusInView = useInView(blastRadiusRef, { once: true, margin: "-100px" });

  // Card D: Approval Gate Animation
  const [activeStep, setActiveStep] = useState(0);

  useEffect(() => {
    if (prefersReducedMotion) return;

    const interval = setInterval(() => {
      setActiveStep((prev) => (prev + 1) % STEPS.length);
    }, 2500);

    return () => clearInterval(interval);
  }, [prefersReducedMotion]);

  // Card E: Cost Control Animation
  const costControlRef = useRef<HTMLDivElement>(null);
  const costControlInView = useInView(costControlRef, { once: true, margin: "-100px" });

  const cardBaseClasses =
    "rounded-2xl border border-white/[0.06] bg-white/[0.02] p-6 overflow-hidden hover:border-white/10 hover:bg-white/[0.03] transition-colors duration-300 relative flex flex-col";

  return (
    <section id="features" className="bg-[#0d0b0f] py-28 lg:py-36 overflow-hidden">
      <div className="max-w-7xl mx-auto px-6 lg:px-12">
        <Reveal>
          <div className="flex flex-col items-center text-center">
            <span className="font-mono text-[11px] tracking-[0.15em] uppercase text-white/40 mb-4">
              CORE MECHANICS
            </span>
            <h2 className="text-[clamp(2rem,4vw,3.5rem)] font-light tracking-[-0.02em] leading-[1.08] text-white">
              Governance by{" "}
              <span className="font-serif font-normal italic text-white/70">design.</span>
            </h2>
          </div>
        </Reveal>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 mt-16">
          {/* Card A */}
          <div className="md:col-span-7 md:row-span-2">
            <Reveal delay={0}>
              <div
                className={cn(
                  cardBaseClasses,
                  "h-full min-h-[420px] justify-between pb-0 px-0 pt-6 md:pt-8"
                )}
              >
                <div className="px-6 md:px-8 mb-6">
                  <span className="font-mono text-[11px] tracking-[0.15em] uppercase text-white/40 mb-3 block">
                    REAL-TIME ENFORCEMENT
                  </span>
                  <h3 className="text-[1.25rem] text-white tracking-tight mb-2">
                    Governance enforced at every step
                  </h3>
                  <p className="text-[15px] text-white/55 leading-relaxed max-w-sm">
                    Catch rogue changes and compliance violations before they execute, not in
                    post-mortem.
                  </p>
                </div>
                <div className="mt-auto relative w-full h-[280px] bg-[#0d0b0f] border-t border-white/[0.06]">
                  <div className="absolute inset-0 top-[-1px]">
                    <PolicyTerminal compact />
                  </div>
                </div>
              </div>
            </Reveal>
          </div>

          {/* Card B */}
          <div className="md:col-span-5 h-full">
            <Reveal delay={0.08}>
              <div className={cn(cardBaseClasses, "h-full")}>
                <span className="font-mono text-[11px] tracking-[0.15em] uppercase text-white/40 mb-3 block">
                  PERSISTENT CONTEXT
                </span>
                <h3 className="text-[1.25rem] text-white tracking-tight mb-2">
                  Secret-redacted Project Brain
                </h3>
                <p className="text-[13px] text-white/45 mb-6">
                  Embeddings persist across sessions. Secrets are redacted before they reach any
                  LLM.
                </p>

                <div
                  ref={fileTreeRef}
                  className="mt-auto bg-[#0a080c] border border-white/[0.04] rounded-xl p-4 font-mono text-[12px] flex flex-col gap-2"
                >
                  {FILE_TREE.map((file, idx) => {
                    const isRedacted = file.status === "redacted";
                    return (
                      <motion.div
                        key={file.name}
                        initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 5 }}
                        animate={
                          prefersReducedMotion || !fileTreeInView
                            ? { opacity: prefersReducedMotion ? 1 : 0 }
                            : { opacity: 1, y: 0 }
                        }
                        transition={{ delay: prefersReducedMotion ? 0 : idx * 0.1, ease: EASE_OUT }}
                        className="flex items-center gap-3"
                      >
                        <div
                          className={cn(
                            "w-1.5 h-1.5 rounded-full shrink-0",
                            isRedacted ? "bg-red-400" : "bg-emerald-500"
                          )}
                        />
                        <span
                          className={cn(
                            "truncate",
                            isRedacted ? "text-red-400/60 line-through" : "text-white/40"
                          )}
                        >
                          {file.name}
                        </span>
                        {isRedacted && (
                          <span className="ml-auto text-[10px] bg-red-400/10 text-red-400/80 px-1.5 py-0.5 rounded border border-red-400/20 shrink-0">
                            [REDACTED]
                          </span>
                        )}
                      </motion.div>
                    );
                  })}
                </div>
              </div>
            </Reveal>
          </div>

          {/* Card C */}
          <div className="md:col-span-4">
            <Reveal delay={0.16}>
              <div className={cn(cardBaseClasses, "h-full justify-between")}>
                <div>
                  <span className="font-mono text-[11px] tracking-[0.15em] uppercase text-white/40 mb-3 block">
                    SCOPE LIMITS
                  </span>
                  <h3 className="text-[1.125rem] text-white tracking-tight mb-2">
                    Blast Radius caps
                  </h3>
                  <p className="text-[13px] text-white/45 mb-6">
                    Prevent agents from running amok across your codebase.
                  </p>
                </div>

                <div ref={blastRadiusRef} className="mt-4 relative pb-2">
                  <div className="h-2 w-full bg-white/5 rounded-full overflow-hidden relative">
                    <motion.div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-amber-400"
                      initial={{ width: "0%" }}
                      animate={{ width: prefersReducedMotion || !blastRadiusInView ? "0%" : "82%" }}
                      transition={{ duration: 1.2, ease: EASE_OUT, delay: 0.2 }}
                    />
                    {/* Hard cap indicator */}
                    <div className="absolute right-[7%] top-0 bottom-0 w-px bg-red-400/50 z-10" />
                  </div>
                  <div className="flex justify-between items-center mt-3">
                    <span className="font-mono text-[11px] text-white/30">
                      12 / 15 files · 342 / 400 lines
                    </span>
                    <span className="font-mono text-[10px] text-amber-400/80 bg-amber-400/10 px-1.5 py-0.5 rounded border border-amber-400/20">
                      WARN
                    </span>
                  </div>
                </div>
              </div>
            </Reveal>
          </div>

          {/* Card D */}
          <div className="md:col-span-4">
            <Reveal delay={0.24}>
              <div className={cn(cardBaseClasses, "h-full justify-between")}>
                <div>
                  <span className="font-mono text-[11px] tracking-[0.15em] uppercase text-white/40 mb-3 block">
                    HUMAN APPROVAL
                  </span>
                  <h3 className="text-[1.125rem] text-white tracking-tight mb-2">
                    Plan → Review → Execute
                  </h3>
                  <p className="text-[13px] text-white/45 mb-6">
                    Pause execution at critical junctures for manual review.
                  </p>
                </div>

                <div className="mt-auto bg-[#0a080c] border border-white/[0.04] rounded-xl p-3 flex flex-col gap-2">
                  {STEPS.map((step, idx) => {
                    const isActive = idx === activeStep;
                    const isPast = idx < activeStep;
                    return (
                      <div
                        key={step}
                        className={cn(
                          "relative flex items-center justify-between px-3 py-2 rounded-lg text-[12px] font-mono transition-colors duration-300",
                          isActive
                            ? "text-amber-300 border border-amber-400/30"
                            : "text-white/30 border border-white/[0.06] bg-white/[0.02]"
                        )}
                      >
                        {isActive && !prefersReducedMotion && (
                          <motion.div
                            layoutId="gate-indicator"
                            className="absolute inset-0 rounded-lg bg-amber-400/15"
                            transition={SPRING_LAYOUT}
                            initial={false}
                          />
                        )}
                        {isActive && prefersReducedMotion && (
                          <div className="absolute inset-0 rounded-lg bg-amber-400/15" />
                        )}
                        <span className="relative z-10">{step}</span>
                        <span className="relative z-10">
                          {isPast ? (
                            <CheckCircle className="w-3.5 h-3.5 text-emerald-500/80" />
                          ) : isActive ? (
                            <AlertTriangle className="w-3.5 h-3.5" />
                          ) : (
                            <div className="w-3.5 h-3.5 rounded-full border border-white/20" />
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </Reveal>
          </div>

          {/* Card E */}
          <div className="md:col-span-4">
            <Reveal delay={0.32}>
              <div className={cn(cardBaseClasses, "h-full justify-between")}>
                <div>
                  <span className="font-mono text-[11px] tracking-[0.15em] uppercase text-white/40 mb-3 block">
                    BUDGET ENFORCEMENT
                  </span>
                  <h3 className="text-[1.125rem] text-white tracking-tight mb-2">
                    Hard caps, not hope
                  </h3>
                  <p className="text-[13px] text-white/45 mb-6">
                    Cut off API requests automatically when thresholds are met.
                  </p>
                </div>

                <div ref={costControlRef} className="mt-auto flex flex-col">
                  <div className="flex items-baseline gap-2 mb-3">
                    <span className="font-mono text-[1.75rem] tracking-tight text-white">
                      $45.20
                    </span>
                    <span className="font-mono text-[11px] text-white/30">of $100 limit</span>
                  </div>

                  <div className="h-1.5 w-full bg-white/5 rounded-full overflow-hidden">
                    <motion.div
                      className="h-full rounded-full bg-emerald-500"
                      initial={{ width: "0%" }}
                      animate={{
                        width: prefersReducedMotion || !costControlInView ? "0%" : "45.2%",
                      }}
                      transition={{ duration: 1, ease: EASE_OUT, delay: 0.3 }}
                    />
                  </div>

                  <div>
                    <span className="font-mono text-[10px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded px-2 py-0.5 mt-4 inline-flex items-center gap-1.5">
                      <CheckCircle className="w-3 h-3" /> Under budget · auto-kill armed
                    </span>
                  </div>
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </div>
    </section>
  );
}
