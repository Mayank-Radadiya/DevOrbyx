import { CustomRulesTable, type CustomRulesTableProps } from "./custom-rules-table";

/** Puts enforcement counts and the searchable rules table in a single view. */
export function CustomRulesView(props: CustomRulesTableProps) {
  const { initialRules, canManage } = props;
  const activeRules = initialRules.filter((rule) => rule.isActive).length;
  const criticalHighRules = initialRules.filter(
    (rule) => rule.severity === "critical" || rule.severity === "high"
  ).length;
  const metrics = [
    { label: "Total rules", value: initialRules.length },
    { label: "Active enforcement", value: activeRules },
    { label: "Critical & high", value: criticalHighRules },
  ];

  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-3 divide-x divide-hairline rounded-(--radius-panel) border border-hairline bg-panel">
        {metrics.map(({ label, value }) => (
          <div key={label} className="grid min-w-0 content-start gap-1 p-3 sm:p-4">
            <dt className="text-meta text-text-muted">{label}</dt>
            <dd className="text-title font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {!canManage && (
        <p className="text-caption text-text-muted">
          Owners and maintainers can edit workspace rules.
        </p>
      )}
      <CustomRulesTable {...props} />
    </div>
  );
}
