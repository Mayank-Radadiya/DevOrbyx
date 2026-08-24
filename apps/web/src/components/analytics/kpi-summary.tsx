import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CheckCircle2, GitPullRequest, ShieldAlert } from "lucide-react";

interface KpiSummaryProps {
  avgAiApprovalRate: number;
  totalPrReviews: number;
  criticalViolations: number;
}

/**
 * Task 103 — top-level KPI cards for the repo analytics window.
 */
export function KpiSummary({
  avgAiApprovalRate,
  totalPrReviews,
  criticalViolations,
}: KpiSummaryProps) {
  const kpis = [
    {
      label: "Avg AI Approval Rate",
      value: `${avgAiApprovalRate}%`,
      icon: CheckCircle2,
      iconClass: "bg-emerald-500/10 text-emerald-500",
    },
    {
      label: "Total AI PR Reviews",
      value: String(totalPrReviews),
      icon: GitPullRequest,
      iconClass: "bg-primary/10 text-primary",
    },
    {
      label: "Critical Guardrail Violations",
      value: String(criticalViolations),
      icon: ShieldAlert,
      iconClass: "bg-red-500/10 text-red-500",
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3" data-testid="repo-kpi-summary">
      {kpis.map(({ label, value, icon: Icon, iconClass }) => (
        <Card key={label} className="border-border/80 bg-card shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
            <div className={`flex size-8 items-center justify-center rounded-lg ${iconClass}`}>
              <Icon className="size-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="font-mono text-2xl font-bold text-foreground">{value}</div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
