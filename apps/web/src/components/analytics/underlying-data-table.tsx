"use client";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { ROI_METHODOLOGY_TEXT } from "./roi-metrics-grid";
import type { RoiPrRow } from "@/lib/roi/queries";

/** Whole seconds → compact "2h" / "1.5h" / "30m" for the transparency table. */
export function formatDurationShort(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return "0m";
  const hours = totalSeconds / 3600;
  if (hours >= 1) {
    const rounded = Math.round(hours * 10) / 10;
    return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded}h`;
  }
  return `${Math.max(1, Math.round(totalSeconds / 60))}m`;
}

const columns: Array<DataTableColumn<RoiPrRow>> = [
  {
    id: "pr",
    header: "PR",
    cell: (row) => (
      <span className="font-mono text-[11px]">
        #{row.prNumber} <span className="text-muted-foreground">{row.repoName}</span>
      </span>
    ),
  },
  {
    id: "difficulty",
    header: "Difficulty",
    cell: (row) => (
      <Badge variant="outline" className="text-[10px]">
        {row.difficulty}
      </Badge>
    ),
  },
  {
    id: "aiTime",
    header: "AI Time",
    cell: (row) => (
      <span title={`AI Time (${formatDurationShort(row.aiSeconds)})`}>
        AI Time ({formatDurationShort(row.aiSeconds)})
      </span>
    ),
  },
  {
    id: "baseline",
    header: "Historical Median",
    cell: (row) =>
      row.baselineSeconds === null ? (
        <Badge variant="secondary" className="text-[10px]">
          needs baseline
        </Badge>
      ) : (
        <span title={`Historical Median (${formatDurationShort(row.baselineSeconds)})`}>
          Historical Median ({formatDurationShort(row.baselineSeconds)})
        </span>
      ),
  },
  {
    id: "cost",
    header: "Cost",
    cell: (row) => <span className="font-mono">${row.costUsd.toFixed(4)}</span>,
  },
  {
    id: "saved",
    header: "Hours Saved",
    cell: (row) =>
      row.hoursSaved === null ? (
        <span className="text-muted-foreground">—</span>
      ) : (
        <span className="font-mono font-medium text-emerald-600 dark:text-emerald-400">
          {`${row.hoursSaved}h`}
        </span>
      ),
  },
];

/**
 * Task 198 — methodology transparency: every merged PR behind the top-line
 * metric, with AI time vs same-difficulty baseline, cost, and delta.
 */
export function UnderlyingDataTable({ rows }: { rows: RoiPrRow[] }) {
  return (
    <Card className="border-border/80 bg-card shadow-xs" data-testid="roi-underlying-card">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-base font-semibold">Underlying data & methodology</CardTitle>
            <CardDescription className="text-xs">{ROI_METHODOLOGY_TEXT}</CardDescription>
          </div>
          <Badge variant="outline" className="text-xs font-normal">
            {rows.length} PR{rows.length === 1 ? "" : "s"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <DataTable
            columns={columns}
            data={rows}
            rowKey={(row) => row.prId}
            emptyMessage="No merged AI PRs yet."
            variant="card"
            className="text-xs"
          />
        </div>
      </CardContent>
    </Card>
  );
}
