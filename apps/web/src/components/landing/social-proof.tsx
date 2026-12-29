import { Shield, Lock, FileSearch } from "lucide-react";
import { SectionHeader } from "@/components/landing/section-header";

const CARDS = [
  {
    icon: Shield,
    eyebrow: "OPEN GOVERNANCE",
    title: "Every change is proposed, reviewed, and approved before execution",
    body: "The approval gate is a hard stop between plan and code. Nothing writes to a branch without explicit human sign-off. Natural-language steering lets reviewers redirect the plan without starting over.",
  },
  {
    icon: Lock,
    eyebrow: "ZERO RETENTION",
    title: "No training on your code. Ever.",
    body: "Ephemeral processing only. Embeddings and repo clones are wiped within 24 hours of disconnect. Secrets are redacted before anything reaches an LLM.",
  },
  {
    icon: FileSearch,
    eyebrow: "AUDIT-READY",
    title: "SOC2-ready event structure from day one",
    body: "Append-only event log captures who authorized which run, the approved plan, and cost. Export for compliance without a retrofit.",
  },
];

/** Summarizes the review, retention, and audit assurances. */
export function SocialProof() {
  return (
    <section className="bg-bg py-12 lg:py-16">
      <div className="mx-auto max-w-7xl px-6 lg:px-12">
        <SectionHeader
          className="max-w-3xl"
          title={
            <>
              Built for teams who ship with AI
              <span className="font-serif font-normal text-text-muted italic">
                {" "}
                — and need to trust it.
              </span>
            </>
          }
        />
        <div className="mt-8 grid gap-6 md:grid-cols-3 md:gap-8">
          {CARDS.map(({ eyebrow, title, body, icon: Icon }) => (
            <article key={eyebrow} className="border-t border-border pt-6">
              <Icon aria-hidden className="size-5 text-text-muted" />
              <p className="mt-3 text-caption font-medium text-text-muted">{eyebrow}</p>
              <h3 className="mt-2 text-xl leading-snug font-medium">{title}</h3>
              <p className="mt-3 text-ui leading-relaxed text-text-muted">{body}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
