import { Minus, Plus } from "lucide-react";
import { SectionHeader } from "@/components/landing/section-header";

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

/** Keeps each answer independently expandable through native disclosure controls. */
export function FaqSection() {
  return (
    <section id="faq" className="scroll-mt-28 bg-bg py-12 lg:py-16">
      <div className="mx-auto max-w-4xl px-6 lg:px-12">
        <SectionHeader
          eyebrow="FAQ"
          title={
            <>
              Questions,{" "}
              <span className="font-serif font-normal text-text-muted italic">answered.</span>
            </>
          }
        />
        <div className="mt-6 divide-y divide-border border-y border-border">
          {FAQS.map((faq) => (
            <details key={faq.q} className="group open:bg-surface">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 rounded-md px-4 py-4 text-base font-medium text-text hover:bg-surface focus-visible:outline-offset-[-2px] [&::-webkit-details-marker]:hidden">
                {faq.q}
                <Plus aria-hidden className="size-4 shrink-0 text-text-muted group-open:hidden" />
                <Minus
                  aria-hidden
                  className="hidden size-4 shrink-0 text-text-muted group-open:block"
                />
              </summary>
              <p className="max-w-[65ch] px-4 pb-4 text-ui leading-relaxed text-text-muted">
                {faq.a}
              </p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
