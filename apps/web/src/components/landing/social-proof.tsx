"use client";

import { Shield, Lock, FileSearch } from "lucide-react";
import { Reveal } from "@/components/landing/reveal";

export function SocialProof() {
  return (
    <section className="bg-[#0d0b0f] py-28 lg:py-36 border-b border-white/5">
      <div className="max-w-7xl mx-auto px-6 lg:px-12">
        <Reveal>
          <h2 className="text-[clamp(2rem,4vw,3.5rem)] font-light tracking-[-0.02em] leading-[1.08] text-white max-w-3xl">
            Built for teams who ship with AI
            <span className="font-serif font-normal italic text-white/70">
              {" "}
              — and need to trust it.
            </span>
          </h2>
        </Reveal>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-16 items-start">
          <Reveal delay={0}>
            <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] hover:border-white/10 hover:bg-white/[0.03] transition-colors duration-300 p-8 md:p-10">
              <Shield className="size-5 text-emerald-400" />
              <div className="font-mono text-[11px] tracking-[0.15em] uppercase text-emerald-400 mt-4">
                OPEN GOVERNANCE
              </div>
              <h3 className="text-lg font-medium text-white mt-3">
                Every change is proposed, reviewed, and approved before execution
              </h3>
              <p className="text-[15px] text-white/50 mt-3 leading-relaxed">
                The approval gate is a hard stop between plan and code. Nothing writes to a branch
                without explicit human sign-off. Natural-language steering lets reviewers redirect
                the plan without starting over.
              </p>
            </div>
          </Reveal>

          <Reveal delay={0.1}>
            <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] hover:border-white/10 hover:bg-white/[0.03] transition-colors duration-300 p-8">
              <Lock className="size-5 text-amber-400" />
              <div className="font-mono text-[11px] tracking-[0.15em] uppercase text-amber-400 mt-4">
                ZERO RETENTION
              </div>
              <h3 className="text-lg font-medium text-white mt-3">
                No training on your code. Ever.
              </h3>
              <p className="text-[15px] text-white/50 mt-3 leading-relaxed">
                Ephemeral processing only. Embeddings and repo clones are wiped within 24 hours of
                disconnect. Secrets are redacted before anything reaches an LLM.
              </p>
            </div>
          </Reveal>

          <Reveal delay={0.2}>
            <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] hover:border-white/10 hover:bg-white/[0.03] transition-colors duration-300 p-8">
              <FileSearch className="size-5 text-indigo-400" />
              <div className="font-mono text-[11px] tracking-[0.15em] uppercase text-indigo-400 mt-4">
                AUDIT-READY
              </div>
              <h3 className="text-lg font-medium text-white mt-3">
                SOC2-ready event structure from day one
              </h3>
              <p className="text-[15px] text-white/50 mt-3 leading-relaxed">
                Append-only event log captures who authorized which run, the approved plan, and
                cost. Export for compliance without a retrofit.
              </p>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
