"use client";

import { useState } from "react";
import { CircleX, ExternalLink, Loader2, Wrench } from "lucide-react";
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
 * Task 185 & 186 — unresolved external CI failures with a "Fix with DevOrbyx"
 * action per run. Clicking dispatches CI log extraction, creates a synthetic issue,
 * and enters the standard autonomous run flow.
 */
export function CiFailuresList({ failures }: { failures: CiFailureSummary[] }) {
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [dispatchedIds, setDispatchedIds] = useState<Set<string>>(new Set());

  if (failures.length === 0) {
    return null;
  }

  const onFix = async (failure: CiFailureSummary) => {
    setLoadingId(failure.id);
    try {
      const res = await fetch(`/api/ci-failures/${failure.id}/fix`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        runId?: string;
        error?: string;
        code?: string;
      };

      if (!res.ok || !data.success) {
        if (res.status === 404 || res.status === 410 || data.code === "LOGS_EXPIRED") {
          toastManager.add({
            title: "Logs expired or inaccessible",
            description:
              data.error ||
              "GitHub CI logs could not be retrieved because they have expired or permissions are missing.",
            type: "error",
          });
        } else {
          toastManager.add({
            title: "Failed to dispatch fix",
            description: data.error || "Could not dispatch AI fix for this CI failure.",
            type: "error",
          });
        }
        return;
      }

      setDispatchedIds((prev) => new Set(prev).add(failure.id));
      toastManager.add({
        title: "Fix dispatched with DevOrbyx",
        description: `Autonomous run initiated for failure in ${failure.jobName || failure.eventType}. Review plan once generated.`,
        type: "success",
      });
    } catch {
      toastManager.add({
        title: "Network error",
        description: "Failed to connect to the fix dispatch endpoint.",
        type: "error",
      });
    } finally {
      setLoadingId(null);
    }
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
              disabled={loadingId === f.id || dispatchedIds.has(f.id)}
              data-testid={`fix-with-devorbit-${f.id}`}
            >
              {loadingId === f.id ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Wrench className="size-4" />
              )}
              <span>{dispatchedIds.has(f.id) ? "Fix Dispatched" : "Fix with DevOrbyx"}</span>
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
