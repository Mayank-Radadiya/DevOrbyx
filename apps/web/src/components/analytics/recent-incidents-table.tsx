"use client";

import { ShieldAlert, AlertCircle, CheckCircle2, Search, Link as LinkIcon } from "lucide-react";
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
        <Badge variant="destructive" className="font-mono text-[10px] uppercase">
          SEV-1 Critical
        </Badge>
      );
    case "sev2":
      return (
        <Badge
          variant="secondary"
          className="border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 font-mono text-[10px] uppercase"
        >
          SEV-2 Major
        </Badge>
      );
    case "sev3":
      return (
        <Badge variant="outline" className="text-muted-foreground font-mono text-[10px] uppercase">
          SEV-3 Minor
        </Badge>
      );
  }
}

function getStatusBadge(status: "investigating" | "identified" | "resolved") {
  switch (status) {
    case "resolved":
      return (
        <Badge
          variant="outline"
          className="border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 gap-1 text-[10px]"
        >
          <CheckCircle2 className="size-3" />
          Resolved
        </Badge>
      );
    case "identified":
      return (
        <Badge
          variant="outline"
          className="border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400 gap-1 text-[10px]"
        >
          <Search className="size-3" />
          Identified
        </Badge>
      );
    case "investigating":
      return (
        <Badge
          variant="outline"
          className="border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 gap-1 text-[10px] animate-pulse"
        >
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

export function RecentIncidentsTable({
  incidents = [],
  isLoading = false,
}: RecentIncidentsTableProps) {
  return (
    <Card className="border-border/80 bg-card shadow-xs" data-testid="recent-incidents-card">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex size-8 items-center justify-center rounded-lg bg-red-500/10 text-red-500">
              <ShieldAlert className="size-4" />
            </div>
            <div>
              <CardTitle className="text-base font-semibold">
                Recent Incidents &amp; Outages
              </CardTitle>
              <CardDescription className="text-xs">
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
              <div key={i} className="h-10 w-full animate-pulse rounded bg-muted/40" />
            ))}
          </div>
        ) : incidents.length === 0 ? (
          <div
            className="flex flex-col items-center justify-center p-12 text-center text-muted-foreground"
            data-testid="no-incidents-state"
          >
            <CheckCircle2 className="size-10 text-emerald-500/50 mb-2" />
            <p className="font-medium text-foreground text-sm">No Incidents Recorded</p>
            <p className="text-xs max-w-sm mt-1">
              Zero production outages or degraded services were detected in this time range. 100%
              stability achieved.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table data-testid="recent-incidents-table">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="text-xs">Incident Title</TableHead>
                  <TableHead className="text-xs">Severity</TableHead>
                  <TableHead className="text-xs">Status</TableHead>
                  <TableHead className="text-xs">Repository</TableHead>
                  <TableHead className="text-xs">Caused by Deploy</TableHead>
                  <TableHead className="text-xs">Started</TableHead>
                  <TableHead className="text-xs text-right">Recovery Time</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {incidents.map((incident) => (
                  <TableRow key={incident.id} className="hover:bg-muted/40 text-xs">
                    <TableCell
                      className="font-medium max-w-[240px] truncate"
                      title={incident.title}
                    >
                      {incident.title}
                    </TableCell>
                    <TableCell>{getSeverityBadge(incident.severity)}</TableCell>
                    <TableCell>{getStatusBadge(incident.status)}</TableCell>
                    <TableCell className="text-muted-foreground font-mono text-[11px]">
                      {incident.repoName}
                    </TableCell>
                    <TableCell>
                      {incident.causedByDeploymentId ? (
                        <span
                          className="inline-flex items-center gap-1 font-mono text-[10px] text-primary bg-primary/10 px-1.5 py-0.5 rounded"
                          title={incident.causedByDeploymentId}
                        >
                          <LinkIcon className="size-2.5" />
                          {incident.causedByDeploymentId.slice(0, 8)}...
                        </span>
                      ) : (
                        <span className="text-muted-foreground/60 text-[11px]">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatUtcDateTime(incident.createdAt)}
                    </TableCell>
                    <TableCell className="text-right font-medium">
                      {incident.status === "resolved" && incident.durationMinutes !== null ? (
                        <span className="text-foreground">
                          {formatMinutesHuman(incident.durationMinutes)}
                        </span>
                      ) : (
                        <span className="text-amber-500 font-semibold">Ongoing</span>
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
