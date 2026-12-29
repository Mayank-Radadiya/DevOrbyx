import { SectionHeader } from "@/components/landing/section-header";

const FAILURES = [
  {
    label: "Access",
    text: "Anyone with repo access can dispatch unlimited AI compute on your private code.",
  },
  {
    label: "Visibility",
    text: "You see a diff at the end. Not what the agent did, why, or what it sent to the LLM.",
  },
  {
    label: "Scope",
    text: "No file limits, no line limits. The agent decides how much of your codebase to rewrite.",
  },
  {
    label: "Cost",
    text: "Per-seat pricing with opaque compute. One looping agent burns your monthly budget overnight.",
  },
];

/** Explains the gaps the governance layer addresses. */
export function ProblemFraming() {
  return (
    <section className="border-y border-hairline bg-surface py-12 lg:py-16">
      <div className="mx-auto grid max-w-[79rem] items-start gap-6 px-4 sm:px-6 lg:grid-cols-2 lg:gap-16 xl:px-8">
        <SectionHeader title="What teams need to govern" />
        <dl className="divide-y divide-hairline">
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
