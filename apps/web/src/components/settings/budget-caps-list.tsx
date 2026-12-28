"use client";

import { Trash2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { BudgetSpendProgress } from "./budget-spend-progress";

export interface BudgetCapRow {
  id: string;
  capType: "per_issue" | "per_repo_monthly" | "per_org_monthly";
  capAmount: string;
  currentSpend: string;
  repoId: string | null;
  repoName: string | null;
  issueId: string | null;
  issueNumber: number | null;
  issueTitle: string | null;
}

export const CAP_TYPE_LABELS: Record<BudgetCapRow["capType"], string> = {
  per_issue: "Per issue",
  per_repo_monthly: "Per repo / monthly",
  per_org_monthly: "Org-wide / monthly",
};

/** Renders existing limits and their spend, with status feedback for the list request. */
export function BudgetCapsList({
  caps,
  loading,
  error,
  deletingId,
  onDelete,
}: {
  caps: BudgetCapRow[];
  loading: boolean;
  error: boolean;
  deletingId: string | null;
  onDelete: (id: string) => void;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Existing caps
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <Alert variant="destructive">
            <h3 className="font-semibold">Failed to load budget caps</h3>
            <AlertDescription>Reload the page to try again.</AlertDescription>
          </Alert>
        )}
        {loading ? (
          <div role="status">
            <span className="sr-only">Loading budget caps</span>
            <Skeleton aria-hidden="true" className="h-20 bg-border motion-reduce:animate-none" />
          </div>
        ) : caps.length > 0 ? (
          <ul className="divide-y divide-border">
            {caps.map((row) => {
              const cap = Number(row.capAmount);
              const spent = Number(row.currentSpend);
              const percent = Math.min((spent / cap) * 100, 100);
              const warn = percent >= 80;
              const label = [
                CAP_TYPE_LABELS[row.capType],
                row.repoName,
                row.issueNumber === null ? null : `#${row.issueNumber}`,
              ]
                .filter(Boolean)
                .join(" · ");

              return (
                <li key={row.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <h3 className="text-sm font-medium tabular-nums wrap-anywhere">{label}</h3>
                      <div className="flex flex-wrap items-center gap-2 tabular-nums">
                        <p
                          className={
                            warn
                              ? "text-sm font-medium text-danger"
                              : "text-sm text-muted-foreground"
                          }
                        >
                          ${spent.toFixed(6)} of ${cap.toFixed(2)} spent
                        </p>
                        {warn && <Badge variant="error">≥80%</Badge>}
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Delete cap"
                      aria-description={label}
                      onClick={() => onDelete(row.id)}
                      disabled={deletingId === row.id}
                    >
                      {deletingId === row.id ? (
                        <Spinner className="size-4 motion-reduce:animate-none" />
                      ) : (
                        <Trash2 aria-hidden="true" className="size-4" />
                      )}
                    </Button>
                  </div>
                  <BudgetSpendProgress
                    label={`Spend for ${label}`}
                    spent={spent}
                    cap={cap}
                    percent={percent}
                  />
                </li>
              );
            })}
          </ul>
        ) : !error ? (
          <EmptyState
            title="No caps configured yet."
            description="Use the form above to save a budget cap."
            heading="h3"
          />
        ) : null}
      </CardContent>
    </Card>
  );
}
