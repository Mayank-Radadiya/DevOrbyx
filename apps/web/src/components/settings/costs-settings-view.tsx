import type { ComponentProps } from "react";
import { CostBreakdown } from "@/app/dashboard/[slug]/settings/costs/cost-breakdown";
import { SpendCapMeter } from "@/components/redesign/spend-cap-meter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { BudgetSpendProgress } from "./budget-spend-progress";
import { CAP_TYPE_LABELS, type BudgetCapRow } from "./budget-cap-types";
import { CostSeriesChart, type CostSeriesPoint } from "./cost-series-chart";

type BreakdownRows = ComponentProps<typeof CostBreakdown>["rows"];
type SpendCapRow = Pick<
  BudgetCapRow,
  "id" | "capType" | "capAmount" | "currentSpend" | "repoName" | "issueNumber"
>;

/** Leads with the current-period totals, then breaks down recorded spend. */
export function CostsSettingsView({
  grandTotal,
  repositories,
  runs,
  dailySeries,
  caps,
}: {
  grandTotal: number;
  repositories: BreakdownRows;
  runs: BreakdownRows;
  dailySeries: CostSeriesPoint[];
  caps: SpendCapRow[];
}) {
  return (
    <>
      <Card variant="outline">
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            Spend this month
          </CardTitle>
          <CardDescription>Sum of recorded cost deltas since the 1st</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-display font-semibold tracking-tight tabular-nums wrap-anywhere">
            ${grandTotal.toFixed(4)}
          </p>
        </CardContent>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <CostBreakdown
          id="repository-spend"
          title="Spend by repository"
          nameHeading="Repository"
          rows={repositories}
        />
        <CostBreakdown id="run-spend" title="Top runs by spend" nameHeading="Run" rows={runs} />
      </div>

      <Card variant="outline">
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            Budget caps
          </CardTitle>
          <CardDescription>Recorded spending against each cap</CardDescription>
        </CardHeader>
        <CardContent>
          {caps.length === 0 ? (
            <EmptyState title="No budget caps configured." heading="h3" />
          ) : (
            <ul className="divide-y divide-hairline">
              {caps.map((c) => {
                const cap = Number(c.capAmount);
                const spent = Number(c.currentSpend);
                const pct = Math.min((spent / cap) * 100, 100);
                const scope = c.repoName
                  ? `repo · ${c.repoName}`
                  : c.issueNumber
                    ? `issue #${c.issueNumber}`
                    : "organization";
                const label = `${scope} · ${CAP_TYPE_LABELS[c.capType]}`;
                return (
                  <li key={c.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm tabular-nums">
                      <span className="min-w-0 font-medium wrap-anywhere">{label}</span>
                      <span
                        className={
                          pct >= 80 ? "font-semibold text-danger" : "text-muted-foreground"
                        }
                      >
                        ${spent.toFixed(4)} / ${cap.toFixed(2)}
                      </span>
                    </div>
                    {c.capType === "per_org_monthly" ? (
                      <SpendCapMeter label="Organization monthly cap" spent={spent} cap={cap} />
                    ) : (
                      <BudgetSpendProgress
                        label={`Spend for ${label}`}
                        spent={spent}
                        cap={cap}
                        percent={pct}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card variant="outline" className="min-w-0">
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            Daily spend over the last 30 days
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4 sm:px-6">
          {dailySeries.length === 0 ? (
            <EmptyState
              title="No recorded spend yet."
              description="Costs appear here once LLM calls are recorded."
              heading="h3"
            />
          ) : (
            <CostSeriesChart data={dailySeries} />
          )}
        </CardContent>
      </Card>
    </>
  );
}
