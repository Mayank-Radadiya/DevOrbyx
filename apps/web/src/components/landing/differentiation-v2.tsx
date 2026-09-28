"use client";

import { Reveal } from "@/components/landing/reveal";
import { X, Check } from "lucide-react";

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
  return (
    <section className="bg-[#0d0b0f] py-28 lg:py-36">
      <div className="max-w-6xl mx-auto px-6 lg:px-12">
        <Reveal>
          <h2 className="text-[clamp(2rem,4vw,3.5rem)] font-light tracking-[-0.02em] leading-[1.08] text-white text-center">
            Not another coding agent.
          </h2>
          <p className="text-[15px] text-white/55 max-w-2xl mx-auto mt-4 text-center leading-relaxed">
            DevOrbyx wraps any model with governance. You pick the model — we enforce the rules.
          </p>
        </Reveal>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-16">
          <Reveal>
            <div className="rounded-2xl border border-white/[0.06] bg-white/[0.01] p-8 md:p-10 h-full">
              <div className="font-mono text-[11px] tracking-[0.15em] uppercase text-white/30 mb-8">
                SINGLE-PLAYER AGENTS
              </div>

              <div className="divide-y divide-white/[0.04]">
                {ROWS.map((row, i) => (
                  <div key={i} className="py-4 first:pt-0 last:pb-0 flex gap-3">
                    <X className="size-4 text-red-400/50 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-[13px] text-white/35 font-medium">{row.capability}</div>
                      <div className="text-[13px] text-white/30 mt-0.5">{row.before}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </Reveal>

          <Reveal delay={0.15}>
            <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.02] p-8 md:p-10 relative overflow-hidden h-full">
              <div className="absolute top-0 inset-x-0 h-px bg-gradient-to-r from-transparent via-emerald-500/40 to-transparent" />

              <div className="font-mono text-[11px] tracking-[0.15em] uppercase text-emerald-400 mb-8">
                WITH DEVORBYX
              </div>

              <div className="divide-y divide-white/[0.04]">
                {ROWS.map((row, i) => (
                  <div key={i} className="py-4 first:pt-0 last:pb-0 flex gap-3">
                    <Check className="size-4 text-emerald-500 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-[13px] text-white/80 font-medium">{row.capability}</div>
                      <div className="text-[13px] text-white/50 mt-0.5">{row.after}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
