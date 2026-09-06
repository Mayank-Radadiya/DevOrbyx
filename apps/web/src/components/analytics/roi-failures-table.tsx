"use client";

import Link from "next/link";
import { CheckCircle2, OctagonX } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
      <Badge
        variant="secondary"
        className="border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 gap-1 text-[10px]"
      >
        <OctagonX className="size-3" />
        Budget paused
      </Badge>
    );
  }
  return (
    <Badge variant="destructive" className="gap-1 text-[10px]">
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
    <Card className="border-border/80 bg-card shadow-xs" data-testid="roi-failures-card">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-base font-semibold">Recent Failures</CardTitle>
            <CardDescription className="text-xs">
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
          <div
            className="flex flex-col items-center justify-center p-12 text-center text-muted-foreground"
            data-testid="no-failures-state"
          >
            <CheckCircle2 className="size-10 text-emerald-500/50 mb-2" />
            <p className="font-medium text-foreground text-sm">No Failures Recorded</p>
            <p className="text-xs max-w-sm mt-1">
              Zero test failures or budget pauses in this window. Execution is healthy.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table data-testid="roi-failures-table">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="text-xs">Run</TableHead>
                  <TableHead className="text-xs">Status</TableHead>
                  <TableHead className="text-xs">Repository</TableHead>
                  <TableHead className="text-xs text-right">Started</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {failures.map((run) => (
                  <TableRow key={run.id} className="hover:bg-muted/40 text-xs">
                    <TableCell className="font-medium">
                      <Link
                        href={`/dashboard/${orgSlug}/repos/${run.repoId}/runs/${run.id}`}
                        className="font-mono text-[11px] text-primary hover:underline"
                      >
                        {run.id.slice(0, 8)}…
                      </Link>
                    </TableCell>
                    <TableCell>{getFailureBadge(run.status)}</TableCell>
                    <TableCell className="text-muted-foreground font-mono text-[11px] max-w-[240px] truncate">
                      {run.repoName}
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground">
                      {formatUtcDateTime(run.createdAt)}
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
