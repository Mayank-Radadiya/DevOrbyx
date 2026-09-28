"use client";

import { Reveal } from "@/components/landing/reveal";
import { ChevronDown } from "lucide-react";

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
  return (
    <section id="faq" className="bg-[#0d0b0f] py-28 lg:py-36">
      <div className="max-w-3xl mx-auto px-6 lg:px-12">
        <Reveal>
          <span className="font-mono text-[11px] tracking-[0.15em] uppercase text-white/40">
            FAQ
          </span>
          <h2 className="text-[clamp(2rem,4vw,3rem)] font-light tracking-[-0.02em] leading-[1.08] text-white mt-6">
            Questions,{" "}
            <span className="font-serif font-normal italic text-white/70">answered.</span>
          </h2>
        </Reveal>

        <div className="space-y-3 mt-12">
          {FAQS.map((faq, i) => (
            <Reveal key={i} delay={i * 0.05}>
              <details className="rounded-xl border border-white/[0.06] bg-white/[0.02] group">
                <summary className="flex items-center justify-between px-5 py-4 cursor-pointer list-none text-[15px] font-medium text-white [&::-webkit-details-marker]:hidden">
                  {faq.q}
                  <ChevronDown className="size-4 text-white/40 transition-transform duration-300 group-open:rotate-180" />
                </summary>
                <div className="px-5 pb-5 text-[15px] text-white/50 leading-relaxed">{faq.a}</div>
              </details>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
