"use client";

import React, { useRef, useState, useEffect } from "react";
import { motion, useReducedMotion, useInView } from "motion/react";
import {
  Webhook,
  FileCode,
  Shield,
  UserCheck,
  Container,
  GitCompare,
  GitPullRequest,
} from "lucide-react";
import { Reveal } from "@/components/landing/reveal";
import { EASE_OUT } from "@/lib/ease";
import { cn } from "@/lib/utils";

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

export function GovernanceLoop() {
  const containerRef = useRef<HTMLDivElement>(null);
  const isInView = useInView(containerRef, { once: true, margin: "-100px" });
  const prefersReducedMotion = useReducedMotion();
  const [activeStep, setActiveStep] = useState(prefersReducedMotion ? STEPS.length - 1 : -1);

  useEffect(() => {
    if (prefersReducedMotion || !isInView) return;

    let step = 0;
    const interval = setInterval(() => {
      setActiveStep(step);
      step++;
      if (step >= STEPS.length) {
        clearInterval(interval);
      }
    }, 400);

    return () => clearInterval(interval);
  }, [isInView, prefersReducedMotion]);

  return (
    <section id="how-it-works" className="bg-[#0d0b0f] py-28 lg:py-36 overflow-hidden">
      <div className="max-w-7xl mx-auto px-6 lg:px-12">
        <Reveal>
          <div className="flex flex-col items-start gap-4 mb-16">
            <span className="font-mono text-[11px] tracking-[0.15em] uppercase text-white/40">
              THE GOVERNANCE LOOP
            </span>
            <h2 className="text-[clamp(2rem,4vw,3.5rem)] font-light tracking-[-0.02em] leading-[1.08] text-white">
              From issue to merge —{" "}
              <span className="font-serif font-normal italic text-white/70">
                governed at every gate.
              </span>
            </h2>
          </div>
        </Reveal>

        <div ref={containerRef} className="relative w-full">
          {/* Desktop Layout */}
          <div className="hidden lg:flex items-start gap-0 w-full">
            {STEPS.map((step, index) => {
              const isActive = prefersReducedMotion ? true : activeStep >= index;
              const isCurrentActive = activeStep === index;
              const StepIcon = step.icon;

              return (
                <React.Fragment key={step.n}>
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={isInView ? { opacity: 1, y: 0 } : { opacity: 0, y: 10 }}
                    transition={{
                      duration: 0.6,
                      delay: prefersReducedMotion ? 0 : index * 0.1,
                      ease: EASE_OUT,
                    }}
                    className={cn(
                      "flex flex-col rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-5 w-[150px] transition-colors duration-500 shrink-0",
                      step.isGate && "border-emerald-500/20 bg-emerald-500/[0.03]",
                      isActive && !step.isGate && "border-amber-400/30",
                      isActive && step.isGate && "border-emerald-500/50"
                    )}
                  >
                    <span className="font-mono text-[10px] text-white/30">{step.n}</span>
                    <StepIcon
                      className={cn(
                        "size-5 mt-2 transition-colors duration-500",
                        isActive
                          ? step.isGate
                            ? "text-emerald-500"
                            : "text-amber-400"
                          : "text-white/50"
                      )}
                    />
                    <span className="text-[13px] font-medium text-white mt-2">{step.label}</span>
                    <p className="text-[11px] text-white/40 mt-1 leading-snug">{step.detail}</p>
                  </motion.div>

                  {index < STEPS.length - 1 && (
                    <div className="flex-1 flex items-center min-w-[20px] mt-8">
                      <div className="relative h-px w-full bg-gradient-to-r from-white/15 to-white/5 overflow-hidden">
                        {isCurrentActive && !prefersReducedMotion && (
                          <motion.div
                            initial={{ x: "-100%" }}
                            animate={{ x: "100%" }}
                            transition={{ duration: 0.4, ease: "linear" }}
                            className="absolute inset-0 w-full h-full bg-amber-400/50"
                          />
                        )}
                      </div>
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>

          {/* Mobile Layout */}
          <div className="lg:hidden flex flex-col space-y-0">
            {STEPS.map((step, index) => {
              const isActive = prefersReducedMotion ? true : activeStep >= index;
              const isCurrentActive = activeStep === index;
              const StepIcon = step.icon;
              const isLast = index === STEPS.length - 1;

              return (
                <div key={step.n} className="flex min-h-[100px]">
                  <div className="w-8 flex flex-col items-center">
                    <div
                      className={cn(
                        "size-2 rounded-full mt-5 transition-colors duration-500",
                        isActive ? (step.isGate ? "bg-emerald-500" : "bg-amber-400") : "bg-white/20"
                      )}
                    />
                    {!isLast && (
                      <div className="relative flex-1 w-px bg-gradient-to-b from-white/15 to-white/5 mt-1 overflow-hidden">
                        {isCurrentActive && !prefersReducedMotion && (
                          <motion.div
                            initial={{ y: "-100%" }}
                            animate={{ y: "100%" }}
                            transition={{ duration: 0.4, ease: "linear" }}
                            className="absolute inset-0 h-full w-full bg-amber-400/50"
                          />
                        )}
                      </div>
                    )}
                  </div>

                  <motion.div
                    initial={{ opacity: 0, x: -10 }}
                    animate={isInView ? { opacity: 1, x: 0 } : { opacity: 0, x: -10 }}
                    transition={{
                      duration: 0.6,
                      delay: prefersReducedMotion ? 0 : index * 0.1,
                      ease: EASE_OUT,
                    }}
                    className={cn(
                      "flex-1 ml-4 mb-8 rounded-xl border border-white/[0.06] bg-white/[0.02] p-5 transition-colors duration-500",
                      step.isGate && "border-emerald-500/20 bg-emerald-500/[0.03]",
                      isActive && !step.isGate && "border-amber-400/30",
                      isActive && step.isGate && "border-emerald-500/50"
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-[10px] text-white/30">{step.n}</span>
                      <StepIcon
                        className={cn(
                          "size-5 transition-colors duration-500",
                          isActive
                            ? step.isGate
                              ? "text-emerald-500"
                              : "text-amber-400"
                            : "text-white/50"
                        )}
                      />
                    </div>
                    <span className="block text-[13px] font-medium text-white mt-3">
                      {step.label}
                    </span>
                    <p className="text-[11px] text-white/40 mt-1 leading-snug">{step.detail}</p>
                  </motion.div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
