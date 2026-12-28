import { SectionHeader } from "@/components/landing/section-header";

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

/** Explains the gaps the governance layer addresses. */
export function ProblemFraming() {
  return (
    <section className="border-y border-border bg-surface py-12 lg:py-16">
      <div className="mx-auto grid max-w-7xl items-start gap-6 px-6 lg:grid-cols-2 lg:gap-16 lg:px-12">
        <SectionHeader eyebrow="The status quo" title="Every AI agent is a single-player tool." />
        <dl className="divide-y divide-border">
          {FAILURES.map((item) => (
            <div key={item.label} className="py-4 first:pt-0 last:pb-0">
              <dt className="text-caption font-medium text-text">{item.label}</dt>
              <dd className="mt-1 max-w-[65ch] text-ui leading-relaxed text-text-muted">
                {item.text}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
