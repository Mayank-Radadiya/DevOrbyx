"use client";

import { Reveal } from "@/components/landing/reveal";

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
  return (
    <section className="bg-[#0d0b0f] py-28 lg:py-36 relative overflow-hidden">
      <div className="max-w-7xl mx-auto px-6 lg:px-12">
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_0.8fr] gap-16 lg:gap-24 items-start">
          <div>
            <Reveal>
              <div className="font-mono text-[11px] tracking-[0.15em] uppercase text-white/40">
                THE STATUS QUO
              </div>
              <h2 className="text-[clamp(2rem,4vw,3.5rem)] font-light tracking-[-0.02em] leading-[1.08] text-white mt-6">
                Every AI agent is a single-player tool.
              </h2>
              <div className="h-px w-full max-w-[200px] bg-gradient-to-r from-white/30 to-transparent mt-8" />
            </Reveal>
          </div>

          <div className="space-y-0 divide-y divide-white/[0.06]">
            {FAILURES.map((item, i) => (
              <Reveal key={item.label} delay={i * 0.08}>
                <div className="py-6 first:pt-0 last:pb-0">
                  <div className="font-mono text-[11px] tracking-[0.15em] uppercase text-red-400/70 mb-2">
                    {item.label}
                  </div>
                  <p className="text-[15px] text-white/55 leading-relaxed">{item.text}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
