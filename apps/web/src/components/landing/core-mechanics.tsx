import { SectionHeader } from "@/components/landing/section-header";
import { SpendCapDemo } from "@/components/landing/spend-cap-demo";

const controls = [
  {
    label: "Scope limits",
    detail:
      "Protect sensitive paths with No-Go Zones and cap how many files or lines an agent can change.",
  },
  {
    label: "Persistent context",
    detail:
      "Project Brain keeps context across runs and redacts secrets before they reach a model.",
  },
  {
    label: "Isolated execution",
    detail: "Keep execution in a sandbox and record each decision for later review.",
  },
];

/** Explains scope, context, and isolation alongside an example of a spend limit. */
export function CoreMechanics() {
  return (
    <section id="features" className="scroll-mt-20 bg-bg py-12 lg:py-16">
      <div className="mx-auto grid max-w-[79rem] min-w-0 gap-8 px-4 sm:px-6 lg:grid-cols-2 lg:gap-16 xl:px-8">
        <div className="min-w-0">
          <SectionHeader title="Set the limits before execution" />
          <dl className="mt-4 divide-y divide-hairline">
            {controls.map(({ label, detail }) => (
              <div
                key={label}
                className="grid gap-1 py-3 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-3"
              >
                <dt className="text-ui font-medium">{label}</dt>
                <dd className="text-ui text-text-muted">{detail}</dd>
              </div>
            ))}
          </dl>
        </div>
        <SpendCapDemo />
      </div>
    </section>
  );
}
