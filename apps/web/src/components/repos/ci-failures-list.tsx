"use client";

import { CircleX, ExternalLink, Wrench } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toastManager } from "@/components/ui/toast";

export interface CiFailureSummary {
  id: string;
  eventType: string;
  jobName: string | null;
  commitSha: string;
  branchName: string | null;
  logUrl: string | null;
  status: string;
  createdAt: string;
}

/**
 * Task 185 — unresolved external CI failures with a "Fix with DevOrbit"
 * call-to-action per run. The button is a stub: AI fix dispatch lands in
 * Task 186.
 */
export function CiFailuresList({ failures }: { failures: CiFailureSummary[] }) {
  if (failures.length === 0) {
    return null;
  }

  const onFix = (failure: CiFailureSummary) => {
    toastManager.add({
      title: "AI fix dispatch coming soon",
      description: `Failure ${failure.commitSha.slice(0, 7)} will be fixable with DevOrbit in Task 186.`,
      type: "info",
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <CircleX className="size-4 text-destructive" />
          Failing CI runs
        </CardTitle>
        <CardDescription>External CI failures awaiting a fix.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2" data-testid="repo-ci-failures">
        {failures.map((f) => (
          <div
            key={f.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 px-3 py-2"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                {f.jobName ?? f.eventType}
                {f.branchName && (
                  <span className="ml-2 font-mono text-xs text-muted-foreground">
                    {f.branchName}
                  </span>
                )}
              </p>
              <p className="mt-0.5 flex items-center gap-2 font-mono text-xs text-muted-foreground">
                <span>{f.commitSha.slice(0, 7)}</span>
                <Badge variant="outline" className="font-mono text-[11px]">
                  {f.eventType}
                </Badge>
                {f.logUrl && (
                  <a
                    href={f.logUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 hover:underline"
                  >
                    logs
                    <ExternalLink className="size-3" />
                  </a>
                )}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onFix(f)}
              data-testid={`fix-with-devorbit-${f.id}`}
            >
              <Wrench className="size-4" />
              <span>Fix with DevOrbit</span>
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
