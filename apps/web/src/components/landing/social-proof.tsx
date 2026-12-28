"use client";

import { motion } from "motion/react";
import { Shield, Lock, FileSearch } from "lucide-react";
import { SectionHeader } from "@/components/landing/section-header";
import { Surface } from "@/components/landing/surface";
import type { Signal } from "@/components/landing/surface";
import { useSectionEnter } from "@/lib/hooks/use-section-enter";

// The three signal colours are not decoration. They carry the same meaning the
// policy terminal already gives them, which is what stops this row reading as
// three arbitrary tinted boxes: green = a run was allowed, amber = a rule is
// being enforced, indigo = a record was captured.
const CARDS = [
  {
    signal: "emerald" as Signal,
    icon: Shield,
    eyebrow: "OPEN GOVERNANCE",
    title: "Every change is proposed, reviewed, and approved before execution",
    body: "The approval gate is a hard stop between plan and code. Nothing writes to a branch without explicit human sign-off. Natural-language steering lets reviewers redirect the plan without starting over.",
  },
  {
    signal: "amber" as Signal,
    icon: Lock,
    eyebrow: "ZERO RETENTION",
    title: "No training on your code. Ever.",
    body: "Ephemeral processing only. Embeddings and repo clones are wiped within 24 hours of disconnect. Secrets are redacted before anything reaches an LLM.",
  },
  {
    signal: "indigo" as Signal,
    icon: FileSearch,
    eyebrow: "AUDIT-READY",
    title: "SOC2-ready event structure from day one",
    body: "Append-only event log captures who authorized which run, the approved plan, and cost. Export for compliance without a retrofit.",
  },
];

export function SocialProof() {
  const { ref: sectionRef, enter } = useSectionEnter<HTMLElement>("dense");

  const TONE: Record<Signal, string> = {
    amber: "text-signal-amber",
    emerald: "text-signal-emerald",
    red: "text-signal-red",
    indigo: "text-signal-indigo",
    neutral: "text-white/40",
  };

  return (
    <section ref={sectionRef} className="bg-ink py-24 lg:py-32">
      <div className="mx-auto max-w-7xl px-6 lg:px-12">
        <motion.div {...enter(0)}>
          <SectionHeader
            className="max-w-3xl"
            title={
              <>
                Built for teams who ship with AI
                <span className="font-serif font-normal italic text-white/70">
                  {" "}
                  — and need to trust it.
                </span>
              </>
            }
          />
        </motion.div>

        {/*
          Deliberately not three equal cards. The lead claim gets a full column
          and a larger headline; the other two support it. Equal thirds made the
          three claims read as interchangeable filler, which is exactly what
          they are not — one is the product, the other two are the assurances.
        */}
        <div className="mt-16 grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
          {CARDS.map((card, i) => {
            const lead = i === 0;
            const Icon = card.icon;
            return (
              <motion.div
                key={card.eyebrow}
                {...enter(1 + i)}
                className={lead ? "lg:row-span-2" : undefined}
              >
                <Surface signal={card.signal} tinted={lead} className="h-full p-8 md:p-10">
                  <Icon className={`size-5 ${TONE[card.signal]}`} />
                  <div
                    className={`mt-4 font-mono text-eyebrow uppercase tracking-[0.15em] ${TONE[card.signal]}`}
                  >
                    {card.eyebrow}
                  </div>
                  <h3
                    className={
                      lead
                        ? "mt-3 text-xl leading-snug font-medium text-white md:text-2xl"
                        : "mt-3 text-body leading-snug font-medium text-white/90"
                    }
                  >
                    {card.title}
                  </h3>
                  <p className="mt-3 text-body leading-relaxed text-white/50">{card.body}</p>
                </Surface>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
