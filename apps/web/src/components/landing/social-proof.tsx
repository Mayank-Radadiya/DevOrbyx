import { SectionHeader } from "@/components/landing/section-header";

const CARDS = [
  {
    title: "Every change is proposed, reviewed, and approved before execution",
    body: "The approval gate is a hard stop between plan and code. Nothing writes to a branch without explicit human sign-off. Natural-language steering lets reviewers redirect the plan without starting over.",
  },
  {
    title: "No training on your code. Ever.",
    body: "Ephemeral processing only. Embeddings and repo clones are wiped within 24 hours of disconnect. Secrets are redacted before anything reaches an LLM.",
  },
  {
    title: "SOC2-ready event structure from day one",
    body: "Append-only event log captures who authorized which run, the approved plan, and cost. Export for compliance without a retrofit.",
  },
];

/** Summarizes the review, retention, and audit assurances. */
export function SocialProof() {
  return (
    <section className="bg-bg py-12 lg:py-16">
      <div className="mx-auto max-w-[79rem] px-4 sm:px-6 xl:px-8">
        <SectionHeader title="Review, privacy, and audit history" />
        <div className="mt-8 grid gap-6 md:grid-cols-3 md:gap-8">
          {CARDS.map(({ title, body }) => (
            <article key={title} className="border-t border-hairline pt-4">
              <h3 className="text-section font-medium tracking-tight">{title}</h3>
              <p className="mt-3 text-ui leading-relaxed text-text-muted">{body}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
