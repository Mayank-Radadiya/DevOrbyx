"use client";

import { motion } from "motion/react";
import { X, Check } from "lucide-react";
import { SectionHeader } from "@/components/landing/section-header";
import { useSectionEnter } from "@/lib/hooks/use-section-enter";

const ROWS = [
  {
    capability: "Agent access",
    before: "Whoever has repo access can trigger unlimited runs",
    after: "Role-gated propose → approve → dispatch workflow",
  },
  {
    capability: "Run visibility",
    before: "Log dump and final diff — no context on decisions",
    after: "Live step-by-step activity feed with full replay",
  },
  {
    capability: "Codebase context",
    before: "Rebuilt or partial per run, secrets included",
    after: "Persistent Project Brain, secret-redacted before LLM",
  },
  {
    capability: "Cost control",
    before: "Per-seat pricing, opaque compute, no hard limits",
    after: "Hard caps + auto-kill, BYOK option, pre-run estimates",
  },
  {
    capability: "Change scope",
    before: "Unbounded — agent decides how much to rewrite",
    after: "Blast Radius caps + No-Go Zones enforced before dispatch",
  },
];

export function Differentiation() {
  /*
    Single animation owner for the whole section. The old version ran a
    `Reveal` on the header, a `Reveal` on each column, and a third stagger
    inside — three systems racing on the same nodes.
  */
  const { ref: sectionRef, enter } = useSectionEnter<HTMLElement>("statement");

  return (
    <section
      ref={sectionRef}
      className="wash-sunk border-y border-white/[0.04] bg-ink-sunk py-32 lg:py-44"
    >
      <div className="mx-auto max-w-6xl px-6 lg:px-12">
        <motion.div {...enter(0)}>
          <SectionHeader
            align="center"
            title="Not another coding agent."
            lede="DevOrbyx wraps any model with governance. You pick the model — we enforce the rules."
          />
        </motion.div>

        {/*
          One ledger, not two cards. Each capability is a single row element
          holding both cells, so `group/row` lights the before and the after
          together with no shared state and no JS — and every row inherits the
          same `grid-cols-*`, so the two columns cannot drift out of alignment.
          On mobile the pair stacks, which still reads before-then-after.

          The `gap-px` + opaque cell backgrounds come from the hero: the grid's
          own background shows through every 1px gap, in both directions.
        */}
        <motion.div
          {...enter(1)}
          className="mt-16 grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.06]"
        >
          <div className="grid grid-cols-1 gap-px bg-white/[0.06] md:grid-cols-2">
            <div className="bg-ink-sunk px-6 py-5 font-mono text-eyebrow tracking-[0.15em] uppercase text-white/30 md:px-8">
              SINGLE-PLAYER AGENTS
            </div>
            <div className="bg-ink-sunk px-6 py-5 font-mono text-eyebrow tracking-[0.15em] uppercase text-signal-emerald md:px-8">
              WITH DEVORBYX
            </div>
          </div>

          {ROWS.map((row, i) => (
            <motion.div
              key={row.capability}
              {...enter(2 + i)}
              className="group/row relative grid grid-cols-1 gap-px bg-white/[0.06] md:grid-cols-2"
            >
              <span className="pointer-events-none absolute inset-y-0 left-0 w-px origin-top scale-y-0 bg-signal-emerald/70 transition-transform duration-500 ease-out group-hover/row:scale-y-100" />

              <div className="bg-ink-sunk px-6 py-5 transition-colors duration-500 ease-out group-hover/row:bg-white/[0.03] md:px-8">
                <div className="flex gap-3">
                  <X className="size-4 shrink-0 translate-y-0.5 text-signal-red/50 transition-all duration-500 ease-out group-hover/row:scale-110 group-hover/row:text-signal-red/80" />
                  <div>
                    <div className="text-caption font-medium text-white/35 transition-colors duration-500 ease-out group-hover/row:text-white/70">
                      {row.capability}
                    </div>
                    <div className="mt-0.5 text-caption text-white/30 transition-colors duration-500 ease-out group-hover/row:text-white/45">
                      {row.before}
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-ink-sunk px-6 py-5 transition-colors duration-500 ease-out group-hover/row:bg-white/[0.03] md:px-8">
                <div className="flex gap-3">
                  <Check className="size-4 shrink-0 translate-y-0.5 text-signal-emerald transition-all duration-500 ease-out group-hover/row:scale-110" />
                  <div>
                    <div className="text-caption font-medium text-white/80 transition-colors duration-500 ease-out group-hover/row:text-white">
                      {row.capability}
                    </div>
                    <div className="mt-0.5 text-caption text-white/50 transition-colors duration-500 ease-out group-hover/row:text-white/70">
                      {row.after}
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          ))}
        </motion.div>
      </div>
    </section>
  );
}
