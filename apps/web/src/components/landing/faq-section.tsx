"use client";

import { motion } from "motion/react";
import { SectionHeader } from "@/components/landing/section-header";
import { useSectionEnter } from "@/lib/hooks/use-section-enter";

const FAQS = [
  {
    q: "Does DevOrbyx replace my coding agent?",
    a: "No. DevOrbyx wraps your existing agent (Claude, GPT, Gemini) with governance. You pick the model — we enforce the rules.",
  },
  {
    q: "How fast can I start?",
    a: "Minutes. Install the GitHub App, set No-Go Zones and spend caps in .devorbyx.yml, and dispatch your first governed run.",
  },
  {
    q: "What happens if an agent exceeds its budget?",
    a: "It auto-pauses, saves state, and alerts the maintainer. No surprise bills, no runaway compute.",
  },
  {
    q: "Can outside contributors use AI on my repo?",
    a: "Yes, safely. Public claim flow gives contributors sandboxed AI help without commit access. You approve every PR before merge.",
  },
  {
    q: "Do you train on my code?",
    a: "No. Zero-retention processing. Embeddings and repo clones are wiped within 24 hours of disconnect.",
  },
];

export function FaqSection() {
  // One owner for the whole section. The old version ran a `Reveal` on the
  // header and another per FAQ row, which fought each other on the way in.
  const { ref: sectionRef, enter } = useSectionEnter<HTMLElement>("dense");

  return (
    <section ref={sectionRef} id="faq" className="scroll-mt-28 bg-ink py-24 lg:py-32">
      {/*
        A 4xl measure, not 3xl. The reading column was fine; the drop from 7xl
        to 3xl between two full-width sections is what read as a mistake.
      */}
      <div className="mx-auto max-w-4xl px-6 lg:px-12">
        <motion.div {...enter(0)}>
          <SectionHeader
            eyebrow="FAQ"
            title={
              <>
                Questions,{" "}
                <span className="font-serif font-normal italic text-white/70">answered.</span>
              </>
            }
          />
        </motion.div>

        {/*
          A ledger, not a stack of five identical rounded boxes. Height animates
          via `::details-content` in globals.css, and the indicator morphs
          plus → minus via the `.faq-toggle` pseudo bars.
        */}
        <motion.div
          {...enter(1)}
          className="mt-12 grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.06]"
        >
          {FAQS.map((faq, i) => (
            <motion.details
              key={faq.q}
              {...enter(2 + i)}
              className="faq-item group bg-ink transition-colors duration-500 ease-out hover:bg-white/[0.03] open:bg-white/[0.02]"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 px-6 py-5 text-body font-medium text-white focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-200 [&::-webkit-details-marker]:hidden">
                {faq.q}
                <span className="faq-toggle text-white/40 transition-colors duration-500 ease-out group-open:text-signal-amber" />
              </summary>
              <div className="px-6 pb-6 text-body leading-relaxed text-white/50">{faq.a}</div>
            </motion.details>
          ))}
        </motion.div>
      </div>
    </section>
  );
}
