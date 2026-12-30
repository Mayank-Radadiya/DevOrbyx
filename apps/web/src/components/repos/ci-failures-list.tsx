"use client";

import { useState } from "react";
import { CircleX, ExternalLink, Loader2, Wrench } from "lucide-react";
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
    <section className="min-w-0 rounded-xl border border-hairline bg-panel">
      <header className="flex flex-wrap items-center gap-2 border-b border-hairline px-4 py-3">
        {failures.length > 0 && <CircleX aria-hidden="true" className="size-4 text-danger" />}
        <h2 className="text-section font-medium tracking-tight">Failing CI runs</h2>
        {failures.length > 0 && <Badge variant="destructive">{failures.length} shown</Badge>}
      </header>
      {failures.length === 0 && (
        <p className="px-4 py-5 text-caption text-text-muted">No unresolved CI failures.</p>
      )}
      <ul className="divide-y divide-hairline" data-testid="repo-ci-failures">
        {failures.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0 flex-[1_1_14rem]">
              <p className="text-ui wrap-anywhere font-medium">
                {f.jobName ?? f.eventType}
                {f.branchName && (
                  <span className="ml-2 font-mono text-xs text-text-muted">{f.branchName}</span>
                )}
              </p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-caption wrap-anywhere text-text-muted">
                <span>{f.commitSha.slice(0, 7)}</span>
                <Badge variant="outline" className="font-mono text-[11px]">
                  {f.eventType}
                </Badge>
                {f.logUrl && (
                  <a
                    href={f.logUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-(--target) items-center gap-1 rounded-sm text-primary hover:underline"
                  >
                    Logs
                    <ExternalLink aria-hidden="true" className="size-3" />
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
                <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
              ) : (
                <Wrench aria-hidden="true" className="size-4" />
              )}
              <span>{dispatchedIds.has(f.id) ? "Fix Dispatched" : "Fix with DevOrbyx"}</span>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
