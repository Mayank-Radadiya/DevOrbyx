"use client";

import { motion } from "motion/react";

import { SectionHeader } from "@/components/landing/section-header";
import { useSectionEnter } from "@/lib/hooks/use-section-enter";

const FAILURES = [
  {
    label: "ACCESS",
    text: "Anyone with repo access can dispatch unlimited AI compute on your private code.",
  },
  {
    label: "VISIBILITY",
    text: "You see a diff at the end. Not what the agent did, why, or what it sent to the LLM.",
  },
  {
    label: "SCOPE",
    text: "No file limits, no line limits. The agent decides how much of your codebase to rewrite.",
  },
  {
    label: "COST",
    text: "Per-seat pricing with opaque compute. One looping agent burns your monthly budget overnight.",
  },
];

export function ProblemFraming() {
  /*
    A statement section: one idea, a lot of air, so it gets the slow blurred
    arrival. The single observer also gates the list — the old version wrapped
    each item in its own `Reveal`, so four independent blur+lift animations
    started at four different moments, a stutter rather than a cascade.
  */
  const { ref: sectionRef, enter } = useSectionEnter<HTMLElement>("statement");

  return (
    <section
      ref={sectionRef}
      className="wash-sunk relative overflow-hidden border-y border-white/[0.04] bg-ink-sunk py-32 lg:py-44"
    >
      <div className="mx-auto grid max-w-7xl grid-cols-1 items-start gap-16 px-6 lg:grid-cols-[1fr_0.8fr] lg:gap-24 lg:px-12">
        <motion.div {...enter(0)}>
          <SectionHeader eyebrow="The status quo" title="Every AI agent is a single-player tool." />
          <div className="hairline-rule mt-8 w-full max-w-[200px]" />
        </motion.div>

        <div className="space-y-0 divide-y divide-white/[0.06]">
          {FAILURES.map((item, i) => (
            <motion.div key={item.label} {...enter(1 + i)}>
              <div className="py-6 first:pt-0 last:pb-0">
                <div className="mb-2 font-mono text-eyebrow tracking-[0.15em] text-signal-red/70 uppercase">
                  {item.label}
                </div>
                <p className="text-body leading-relaxed text-pretty text-white/55">{item.text}</p>
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
