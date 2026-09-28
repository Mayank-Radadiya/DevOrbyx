"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useInView } from "motion/react";
import { SectionHeader } from "@/components/landing/section-header";
import { Surface } from "@/components/landing/surface";
import { PolicyTerminal } from "@/components/landing/policy-terminal";
import { useSectionEnter } from "@/lib/hooks/use-section-enter";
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
  // One scroll trigger for the whole bento. Previously each card was wrapped in
  // its own <Reveal> while its contents ran a second, independent useInView —
  // two animation systems on one subtree, which reads as a stutter rather than
  // a cascade. Now the grid is the single owner and cards inherit from it.
  const {
    ref: gridRef,
    inView: gridInView,
    reducedMotion: prefersReducedMotion,
    enter,
  } = useSectionEnter<HTMLDivElement>("dense");

  // Card D: Approval Gate Animation. Paused while the card is offscreen — an
  // interval that keeps re-rendering a 2.5s loop below the fold costs frames
  // for an animation nobody is watching.
  const gateRef = useRef<HTMLDivElement>(null);
  const gateInView = useInView(gateRef, { once: false, margin: "-120px" });
  const [activeStep, setActiveStep] = useState(0);

  useEffect(() => {
    if (prefersReducedMotion || !gateInView) return;

    const interval = setInterval(() => {
      setActiveStep((prev) => (prev + 1) % STEPS.length);
    }, 2500);

    return () => clearInterval(interval);
  }, [prefersReducedMotion, gateInView]);

  // Card C: Blast Radius. Card E: Cost Control.
  const blastRadiusRef = useRef<HTMLDivElement>(null);
  const blastRadiusInView = useInView(blastRadiusRef, { once: true, margin: "-100px" });

  const costControlRef = useRef<HTMLDivElement>(null);
  const costControlInView = useInView(costControlRef, { once: true, margin: "-100px" });

  /**
   * The bento is two full rows, 7/5 then 4/4/4.
   *
   * This used to be a 7-wide card with `md:row-span-2` sitting beside a 5-wide
   * and three 4-wides. That never produced a real two-row span: sparse packing
   * put C at row 2 cols 8–11, spilled D and E onto row 3, and left col 12 of
   * row 2 and cols 9–12 of row 3 empty. The spanned card then stretched to
   * B + C while holding ~370px of content, and `justify-between` opened a
   * ~270px hole in the middle of it. Sizing to the content removes the hole
   * instead of filling it with filler.
   */
  return (
    <section id="features" className="relative scroll-mt-28 overflow-hidden bg-ink py-24 lg:py-32">
      {/* The hero's lattice, at a third of its strength. Without it this is the
          largest uninterrupted plane on the page. */}
      <div aria-hidden className="hairline-grid-dark pointer-events-none absolute inset-0" />
      <div className="relative mx-auto max-w-7xl px-6 lg:px-12">
        <SectionHeader
          align="center"
          eyebrow="Core Mechanics"
          title={
            <>
              Governance by{" "}
              <span className="font-serif font-normal italic text-white/70">design.</span>
            </>
          }
        />

        <motion.div ref={gridRef} className="mt-16 grid grid-cols-1 gap-4 md:grid-cols-12">
          {/* Card A — the terminal, at the height the terminal actually needs. */}
          <motion.div {...enter(0)} className="md:col-span-7">
            <Surface className="flex h-full flex-col px-0 pt-6 pb-0 md:pt-8">
              <div className="mb-6 px-6 md:px-8">
                <span className="mb-3 block font-mono text-eyebrow tracking-[0.15em] text-white/40 uppercase">
                  REAL-TIME ENFORCEMENT
                </span>
                <h3 className="mb-2 text-[1.25rem] tracking-tight text-white">
                  Governance enforced at every step
                </h3>
                <p className="max-w-sm text-body leading-relaxed text-white/55">
                  Catch rogue changes and compliance violations before they execute, not in
                  post-mortem.
                </p>
              </div>
              {/* Was h-[280px] overflow-hidden around a ~352px terminal, which
                  clipped the header and the bottom of the feed. */}
              <div className="mt-auto w-full">
                <PolicyTerminal compact className="rounded-none border-0" />
              </div>
            </Surface>
          </motion.div>

          {/* Card B — file tree */}
          <motion.div {...enter(1)} className="md:col-span-5">
            <Surface className="flex h-full flex-col p-6">
              <span className="mb-3 block font-mono text-eyebrow tracking-[0.15em] text-white/40 uppercase">
                PERSISTENT CONTEXT
              </span>
              <h3 className="mb-2 text-[1.25rem] tracking-tight text-white">
                Secret-redacted Project Brain
              </h3>
              <p className="text-caption text-white/45">
                Embeddings persist across sessions. Secrets are redacted before they reach any LLM.
              </p>

              <div className="mt-auto flex flex-1 flex-col justify-center gap-2 rounded-xl border border-white/[0.04] bg-ink-raised p-4 font-mono text-[12px]">
                {FILE_TREE.map((file, idx) => {
                  const isRedacted = file.status === "redacted";
                  return (
                    <motion.div
                      key={file.name}
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 5 }}
                      animate={
                        prefersReducedMotion || gridInView
                          ? { opacity: 1, y: 0 }
                          : { opacity: 0, y: 5 }
                      }
                      transition={{
                        duration: prefersReducedMotion ? 0 : 0.5,
                        ease: EASE_OUT,
                        delay: prefersReducedMotion ? 0 : 0.16 + idx * 0.06,
                      }}
                      className="flex items-center gap-3"
                    >
                      <div
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          isRedacted ? "bg-signal-red" : "bg-signal-emerald"
                        )}
                      />
                      <span
                        className={cn(
                          "truncate",
                          isRedacted ? "text-signal-red/60 line-through" : "text-white/40"
                        )}
                      >
                        {file.name}
                      </span>
                      {isRedacted && (
                        <span className="ml-auto shrink-0 rounded border border-signal-red/20 bg-signal-red/10 px-1.5 py-0.5 text-[10px] text-signal-red/80">
                          [REDACTED]
                        </span>
                      )}
                    </motion.div>
                  );
                })}
              </div>
            </Surface>
          </motion.div>

          {/* Card C — blast radius */}
          <motion.div {...enter(2)} className="md:col-span-4">
            <Surface className="flex h-full flex-col justify-between p-6">
              <div>
                <span className="mb-3 block font-mono text-eyebrow tracking-[0.15em] text-white/40 uppercase">
                  SCOPE LIMITS
                </span>
                <h3 className="mb-2 text-[1.125rem] tracking-tight text-white">
                  Blast Radius caps
                </h3>
                <p className="text-caption text-white/45">
                  Prevent agents from running amok across your codebase.
                </p>
              </div>

              <div ref={blastRadiusRef} className="relative mt-4 pb-2">
                <div className="relative h-2 w-full overflow-hidden rounded-full bg-white/5">
                  <motion.div
                    className="h-full rounded-full bg-gradient-to-r from-signal-emerald to-signal-amber"
                    initial={{ width: "0%" }}
                    animate={{ width: prefersReducedMotion || !blastRadiusInView ? "0%" : "82%" }}
                    transition={{ duration: 1.2, ease: EASE_OUT, delay: 0.2 }}
                  />
                  {/* Hard cap indicator */}
                  <div className="absolute top-0 right-[7%] bottom-0 z-10 w-px bg-signal-red/50" />
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <span className="font-mono text-eyebrow text-white/30">
                    12 / 15 files · 342 / 400 lines
                  </span>
                  <span className="rounded border border-signal-amber/20 bg-signal-amber/10 px-1.5 py-0.5 font-mono text-[10px] text-signal-amber/80">
                    WARN
                  </span>
                </div>
              </div>
            </Surface>
          </motion.div>

          {/* Card D — approval gate */}
          <motion.div {...enter(3)} className="md:col-span-4">
            <Surface className="flex h-full flex-col justify-between p-6">
              <div>
                <span className="mb-3 block font-mono text-eyebrow tracking-[0.15em] text-white/40 uppercase">
                  HUMAN APPROVAL
                </span>
                <h3 className="mb-2 text-[1.125rem] tracking-tight text-white">
                  Plan → Review → Execute
                </h3>
                <p className="text-caption text-white/45">
                  Pause execution at critical junctures for manual review.
                </p>
              </div>

              <div
                ref={gateRef}
                className="mt-auto flex flex-col gap-2 rounded-xl border border-white/[0.04] bg-ink-raised p-3"
              >
                {STEPS.map((step, idx) => {
                  const isActive = idx === activeStep;
                  const isPast = idx < activeStep;
                  return (
                    <div
                      key={step}
                      className={cn(
                        "relative flex items-center justify-between rounded-lg px-3 py-2 font-mono text-[12px] transition-colors duration-300",
                        isActive
                          ? "border border-signal-amber/30 text-amber-300"
                          : "border border-white/[0.06] bg-white/[0.02] text-white/30"
                      )}
                    >
                      {isActive && !prefersReducedMotion && (
                        <motion.div
                          layoutId="gate-indicator"
                          className="absolute inset-0 rounded-lg bg-signal-amber/15"
                          transition={SPRING_LAYOUT}
                          initial={false}
                        />
                      )}
                      {isActive && prefersReducedMotion && (
                        <div className="absolute inset-0 rounded-lg bg-signal-amber/15" />
                      )}
                      <span className="relative z-10">{step}</span>
                      <span className="relative z-10">
                        {isPast ? (
                          <CheckCircle className="size-3.5 text-signal-emerald/80" />
                        ) : isActive ? (
                          <AlertTriangle className="size-3.5" />
                        ) : (
                          <div className="size-3.5 rounded-full border border-white/20" />
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </Surface>
          </motion.div>

          {/* Card E — cost control */}
          <motion.div {...enter(4)} className="md:col-span-4">
            <Surface className="flex h-full flex-col justify-between p-6">
              <div>
                <span className="mb-3 block font-mono text-eyebrow tracking-[0.15em] text-white/40 uppercase">
                  BUDGET ENFORCEMENT
                </span>
                <h3 className="mb-2 text-[1.125rem] tracking-tight text-white">
                  Hard caps, not hope
                </h3>
                <p className="text-caption text-white/45">
                  Cut off API requests automatically when thresholds are met.
                </p>
              </div>

              <div ref={costControlRef} className="mt-auto flex flex-col">
                <div className="mb-3 flex items-baseline gap-2">
                  <span className="font-mono text-[1.75rem] tracking-tight text-white tabular-nums">
                    $45.20
                  </span>
                  <span className="font-mono text-eyebrow text-white/30">of $100 limit</span>
                </div>

                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/5">
                  <motion.div
                    className="h-full rounded-full bg-signal-emerald"
                    initial={{ width: "0%" }}
                    animate={{
                      width: prefersReducedMotion || !costControlInView ? "0%" : "45.2%",
                    }}
                    transition={{ duration: 1, ease: EASE_OUT, delay: 0.3 }}
                  />
                </div>

                <span className="mt-4 inline-flex items-center gap-1.5 self-start rounded border border-signal-emerald/20 bg-signal-emerald/10 px-2 py-0.5 font-mono text-[10px] text-signal-emerald">
                  <CheckCircle className="size-3" /> Under budget · auto-kill armed
                </span>
              </div>
            </Surface>
          </motion.div>
        </motion.div>
      </div>
    </section>
  );
}
