const METRICS = [
  { label: "Secrets Leaked", value: "0", text: "Local PII scan before LLM egress" },
  {
    label: "Unapproved Drift",
    value: "0%",
    text: "Blast Radius + No-Go Zones enforced pre-dispatch",
  },
  { label: "Cost Overruns", value: "0", text: "Hard caps + auto-kill on every run" },
];

/** Presents the three enforcement outcomes as a semantic definition list. */
export function CredibilityBar() {
  return (
    <div className="mx-auto max-w-7xl px-6 pb-12 lg:px-12 lg:pb-16">
      <dl className="grid grid-cols-1 gap-6 sm:grid-cols-3 sm:gap-8">
        {METRICS.map((metric) => (
          <div key={metric.label}>
            <dt className="text-caption font-medium text-text-muted">{metric.label}</dt>
            <dd className="mt-2">
              <span className="text-display leading-none font-medium tabular-nums">
                {metric.value}
              </span>
              <p className="mt-2 text-ui text-text-muted">{metric.text}</p>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
