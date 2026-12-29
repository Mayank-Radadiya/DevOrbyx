"use client";

import Link from "next/link";
import { OctagonX } from "lucide-react";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { RoiFailureItem } from "@/lib/roi-analytics";

interface RoiFailuresTableProps {
  failures: RoiFailureItem[];
  orgSlug: string;
}

function getFailureBadge(status: string) {
  if (status === "paused_budget_exceeded") {
    return (
      <Badge variant="secondary" className="border-warning bg-surface text-warning gap-1 text-xs">
        <OctagonX className="size-3" />
        Budget paused
      </Badge>
    );
  }
  return (
    <Badge variant="destructive" className="gap-1 text-xs">
      <OctagonX className="size-3" />
      Test failed
    </Badge>
  );
}

function formatUtcDateTime(isoStr: string): string {
  try {
    const d = new Date(isoStr);
    return (
      d.toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "UTC",
      }) + " UTC"
    );
  } catch {
    return isoStr;
  }
}

/** Task 173 — most recent failed / budget-paused runs for owner investigation. */
export function RoiFailuresTable({ failures, orgSlug }: RoiFailuresTableProps) {
  return (
    <Card variant="outline" className="min-w-0" data-testid="roi-failures-card">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle role="heading" aria-level={2} className="text-section leading-snug">
              Recent Failures
            </CardTitle>
            <CardDescription className="text-caption">
              Failed or budget-paused runs needing owner attention
            </CardDescription>
          </div>
          <Badge variant="outline" className="text-xs font-normal">
            {failures.length} recorded
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="p-0">
        {failures.length === 0 ? (
          <EmptyState
            data-testid="no-failures-state"
            title="No Failures Recorded"
            heading="h3"
            description="Zero test failures or budget pauses in this window. Execution is healthy."
          />
        ) : (
          <div className="min-w-0">
            <Table
              data-testid="roi-failures-table"
              className="tabular-nums"
              render={
                <div
                  role="region"
                  tabIndex={0}
                  aria-label="Recent failures"
                  className="focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                />
              }
            >
              <TableCaption className="sr-only">
                Failed or budget-paused runs and their start times.
              </TableCaption>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="text-xs">Run</TableHead>
                  <TableHead className="text-xs">Status</TableHead>
                  <TableHead className="text-xs">Repository</TableHead>
                  <TableHead className="text-xs text-right tabular-nums">Started</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {failures.map((run) => (
                  <TableRow key={run.id} className="hover:bg-background text-xs">
                    <TableCell className="font-medium">
                      <Link
                        href={`/dashboard/${orgSlug}/repos/${run.repoId}/runs/${run.id}`}
                        className="tabular-nums text-xs text-primary hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        {run.id.slice(0, 8)}…
                      </Link>
                    </TableCell>
                    <TableCell>{getFailureBadge(run.status)}</TableCell>
                    <TableCell className="max-w-60 truncate text-caption text-text-muted" title={run.repoName}>
                      {run.repoName}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      <time dateTime={run.createdAt}>{formatUtcDateTime(run.createdAt)}</time>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
