import { PageHeader } from "@/components/redesign/page-header";
import { VulnerabilityTable, type VulnerabilityTableProps } from "./vulnerability-table";

/** Shows the repository’s findings summary and triage controls. */
export function RepoDependenciesView(props: VulnerabilityTableProps) {
  const { initialVulnerabilities: findings } = props;
  const open = findings.filter((finding) => finding.status === "open");
  const critical = open.filter((finding) => finding.severity === "critical").length;
  const high = open.filter((finding) => finding.severity === "high").length;
  const mediumOrLow = open.filter(
    ({ severity }) => severity === "medium" || severity === "low"
  ).length;
  const unknown = open.filter(({ severity }) => severity === "unknown").length;
  const resolved = findings.filter((finding) => finding.status === "resolved").length;
  const ignored = findings.filter((finding) => finding.status === "ignored").length;

  const metrics = [
    { label: "Open CVEs", value: open.length },
    {
      label: "Critical / High",
      value: critical + high,
      detail: `${critical} critical, ${high} high`,
    },
    { label: "Medium / Low", value: mediumOrLow, detail: `${unknown} unknown severity` },
    { label: "Resolved / Ignored", value: resolved, detail: `${ignored} ignored` },
  ];
  const number = new Intl.NumberFormat("en");

  return (
    <div className="mx-auto grid w-full min-w-0 max-w-6xl gap-5 px-4 py-6 sm:px-8">
      <PageHeader
        title="Software Composition Analysis (SCA)"
        description="Vulnerabilities and advisories from dependency lockfiles scanned against Google OSV."
      />
      <dl className="grid grid-cols-2 gap-4 border-b border-hairline pb-4 sm:grid-cols-4">
        {metrics.map(({ label, value, detail }) => (
          <div key={label} className="min-w-0 border-s border-hairline ps-3">
            <dt className="text-caption text-text-muted">{label}</dt>
            <dd className="text-title font-medium tabular-nums">{number.format(value)}</dd>
            {detail && <dd className="text-caption text-text-muted">{detail}</dd>}
          </div>
        ))}
      </dl>
      <VulnerabilityTable {...props} />
    </div>
  );
}
