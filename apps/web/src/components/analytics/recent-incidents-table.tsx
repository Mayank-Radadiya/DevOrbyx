"use client";

import { ShieldAlert, AlertCircle, CheckCircle2, Search, Link as LinkIcon } from "lucide-react";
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
import { formatMinutesHuman } from "./dora-kpis";
import type { DoraIncidentItem } from "@/lib/dora";

export interface RecentIncidentsTableProps {
  incidents: DoraIncidentItem[];
  isLoading?: boolean;
}

function getSeverityBadge(severity: "sev1" | "sev2" | "sev3") {
  switch (severity) {
    case "sev1":
      return (
        <Badge variant="destructive" className="tabular-nums text-xs">
          SEV-1 Critical
        </Badge>
      );
    case "sev2":
      return (
        <Badge
          variant="secondary"
          className="border-warning bg-surface text-warning tabular-nums text-xs"
        >
          SEV-2 Major
        </Badge>
      );
    case "sev3":
      return (
        <Badge variant="outline" className="text-muted-foreground tabular-nums text-xs">
          SEV-3 Minor
        </Badge>
      );
  }
}

function getStatusBadge(status: "investigating" | "identified" | "resolved") {
  switch (status) {
    case "resolved":
      return (
        <Badge variant="outline" className="border-success bg-surface text-success gap-1 text-xs">
          <CheckCircle2 className="size-3" />
          Resolved
        </Badge>
      );
    case "identified":
      return (
        <Badge
          variant="outline"
          className="border-primary/30 bg-background text-primary gap-1 text-xs"
        >
          <Search className="size-3" />
          Identified
        </Badge>
      );
    case "investigating":
      return (
        <Badge variant="outline" className="border-danger bg-surface text-danger gap-1 text-xs">
          <AlertCircle className="size-3" />
          Investigating
        </Badge>
      );
  }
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

/** Lists recent outages and their recovery data. */
export function RecentIncidentsTable({
  incidents = [],
  isLoading = false,
}: RecentIncidentsTableProps) {
  return (
    <Card variant="outline" className="min-w-0" data-testid="recent-incidents-card">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex size-8 items-center justify-center rounded-lg bg-surface text-danger">
              <ShieldAlert className="size-4" />
            </div>
            <div>
              <CardTitle role="heading" aria-level={2} className="text-section leading-snug">
                Recent Incidents &amp; Outages
              </CardTitle>
              <CardDescription className="text-caption">
                Production disruptions impacting Change Failure Rate and MTTR
              </CardDescription>
            </div>
          </div>
          <Badge variant="outline" className="text-xs font-normal">
            {incidents.length} recorded
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="p-0">
        {isLoading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 w-full motion-safe:animate-pulse rounded bg-border" />
            ))}
          </div>
        ) : incidents.length === 0 ? (
          <EmptyState
            data-testid="no-incidents-state"
            title="No Incidents Recorded"
            heading="h3"
            description="Zero production outages or degraded services were detected in this time range. 100% stability achieved."
          />
        ) : (
          <div className="min-w-0">
            <Table
              data-testid="recent-incidents-table"
              className="tabular-nums"
              render={
                <div
                  role="region"
                  tabIndex={0}
                  aria-label="Recent incidents and outages"
                  className="focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                />
              }
            >
              <TableCaption className="sr-only">
                Production disruptions and their recovery times.
              </TableCaption>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="text-xs">Incident Title</TableHead>
                  <TableHead className="text-xs">Severity</TableHead>
                  <TableHead className="text-xs">Status</TableHead>
                  <TableHead className="text-xs">Repository</TableHead>
                  <TableHead className="text-xs">Caused by Deploy</TableHead>
                  <TableHead className="text-xs">Started</TableHead>
                  <TableHead className="text-xs text-right tabular-nums">Recovery Time</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {incidents.map((incident) => (
                  <TableRow key={incident.id} className="hover:bg-background text-xs">
                    <TableCell
                      className="font-medium max-w-[240px] truncate"
                      title={incident.title}
                    >
                      {incident.title}
                    </TableCell>
                    <TableCell>{getSeverityBadge(incident.severity)}</TableCell>
                    <TableCell>{getStatusBadge(incident.status)}</TableCell>
                    <TableCell className="text-muted-foreground tabular-nums text-xs">
                      {incident.repoName}
                    </TableCell>
                    <TableCell>
                      {incident.causedByDeploymentId ? (
                        <span
                          className="inline-flex items-center gap-1 tabular-nums text-xs text-primary bg-primary/10 px-1.5 py-0.5 rounded"
                          title={incident.causedByDeploymentId}
                        >
                          <LinkIcon className="size-2.5" />
                          {incident.causedByDeploymentId.slice(0, 8)}...
                        </span>
                      ) : (
                        <span className="text-muted-foreground text-xs">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      <time dateTime={incident.createdAt}>{formatUtcDateTime(incident.createdAt)}</time>
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-medium">
                      {incident.status === "resolved" && incident.durationMinutes !== null ? (
                        <span className="text-foreground">
                          {formatMinutesHuman(incident.durationMinutes)}
                        </span>
                      ) : (
                        <span className="text-warning font-semibold">Ongoing</span>
                      )}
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
