import { Badge } from "@/components/ui/badge";
import { MetricStrip } from "./metric-strip";

export interface AnalyticsSummary {
  days: number;
  totalPrReviews: number;
  approvedPrs: number;
  overallAiApprovalRate: number;
  totalGuardrailViolations: number;
  criticalViolations: number;
}

export interface OrgKpisProps {
  summary: AnalyticsSummary;
  isLoading?: boolean;
}

/** Summarizes workspace review volume, acceptance, and policy findings. */
export function OrgKpis({ summary, isLoading = false }: OrgKpisProps) {
  const approvalRate = summary?.overallAiApprovalRate ?? 0;
  const isHealthyApproval = approvalRate >= 80;
  const hasCriticalViolations = (summary?.criticalViolations ?? 0) > 0;

  return (
    <MetricStrip
      testId="org-kpis-grid"
      columns="md:grid-cols-3"
      loading={isLoading}
      metrics={[
        {
          label: "Total Org-Wide PR Reviews",
          valueTestId: "kpi-total-pr-reviews",
          value: summary.totalPrReviews.toLocaleString("en-US"),
          detail: `${summary.approvedPrs.toLocaleString("en-US")} approved PRs`,
        },
        {
          label: "Overall AI Approval Rate",
          valueTestId: "kpi-approval-rate",
          value: `${approvalRate.toFixed(1)}%`,
          status: (
            <Badge variant={isHealthyApproval ? "success" : "warning"}>
              {isHealthyApproval ? "Optimal" : "Review Needed"}
            </Badge>
          ),
          detail: "Weighted by PR volume across all repos",
        },
        {
          label: "Total Guardrail Violations",
          valueTestId: "kpi-total-violations",
          value: summary.totalGuardrailViolations.toLocaleString("en-US"),
          status: hasCriticalViolations ? <Badge variant="error">{`${summary.criticalViolations} Critical`}</Badge> : null,
          detail: hasCriticalViolations ? "Requires security review in top repos" : "No critical violations recorded",
        },
      ]}
    />
  );
}
