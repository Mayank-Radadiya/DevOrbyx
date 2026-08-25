"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Play } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { RunStatusBadge } from "@/components/runs/run-status-badge";
import { Input } from "@/components/ui/input";
import { toastManager } from "@/components/ui/toast";

export interface RunListItem {
  id: string;
  status: string;
  createdAt: string | Date;
  issueTitle?: string | null;
  actorUsername?: string | null;
  totalCost?: string | null;
  prUrl?: string | null;
  prNumber?: number | null;
  durationMs?: number | null;
}

interface RunsListViewProps {
  orgId: string;
  repoId: string;
  /** Org slug for dashboard navigation. */
  orgSlug: string;
  initialRuns: RunListItem[];
  canStart: boolean;
  statuses: readonly string[];
  activeStatus: string | null;
  page: number;
  totalPages: number;
  total: number;
  /** Route path without query string; filter/page links are built from it. */
  basePath: string;
}

function formatDuration(ms: number | null | undefined): string | null {
  if (ms == null || ms < 0) return null;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/**
 * Task 68/123 companion — repo runs list with start-run form, status filter,
 * server pagination and a 10s auto-refresh so live runs advance on their own.
 */
export function RunsListView({
  orgId,
  repoId,
  orgSlug,
  initialRuns,
  canStart,
  statuses,
  activeStatus,
  page,
  totalPages,
  total,
  basePath,
}: RunsListViewProps) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [starting, setStarting] = useState(false);

  const href = (status: string | null, p: number) => {
    const qs = new URLSearchParams();
    if (status) qs.set("status", status);
    if (p > 1) qs.set("page", String(p));
    const s = qs.toString();
    return s ? `${basePath}?${s}` : basePath;
  };

  useEffect(() => {
    const t = setInterval(() => router.refresh(), 10_000);
    return () => clearInterval(t);
  }, [router]);

  const start = async () => {
    if (!title.trim()) return;
    setStarting(true);
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim() }),
      });
      const data = (await res.json()) as { runId?: string; error?: string };
      if (!res.ok || !data.runId) {
        toastManager.add({ title: "Could not start run", description: data.error, type: "error" });
        return;
      }
      router.push(`/dashboard/${orgSlug}/repos/${repoId}/runs/${data.runId}`);
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="space-y-6">
      {canStart && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Start a run</CardTitle>
            <CardDescription>
              Describe the change; the agent drafts a work plan for approval.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex gap-3">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Add pagination to the issues list"
              maxLength={500}
              onKeyDown={(e) => e.key === "Enter" && void start()}
              disabled={starting}
            />
            <Button onClick={() => void start()} disabled={starting || !title.trim()}>
              {starting ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
              <span>Start</span>
            </Button>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-1.5" data-testid="runs-status-filter">
        <Link
          href={href(null, 1)}
          scroll={false}
          className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
            !activeStatus
              ? "border-primary bg-primary/10 text-primary"
              : "text-muted-foreground hover:bg-muted/40"
          }`}
        >
          All
        </Link>
        {statuses.map((s) => (
          <Link
            key={s}
            href={href(s, 1)}
            scroll={false}
            className={`rounded-full border px-2.5 py-0.5 font-mono text-xs transition-colors ${
              activeStatus === s
                ? "border-primary bg-primary/10 text-primary"
                : "text-muted-foreground hover:bg-muted/40"
            }`}
          >
            {s}
          </Link>
        ))}
      </div>

      <div className="space-y-2">
        {initialRuns.map((run) => {
          const duration = formatDuration(run.durationMs);
          return (
            <Link
              key={run.id}
              href={`/dashboard/${orgSlug}/repos/${repoId}/runs/${run.id}`}
              className="block rounded-lg border border-border/60 p-3 transition-colors hover:bg-muted/40"
            >
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <RunStatusBadge status={run.status} className="text-xs" />
                {run.issueTitle && (
                  <span className="min-w-0 flex-1 truncate text-sm">{run.issueTitle}</span>
                )}
                {run.prUrl && (
                  <span data-testid="runs-pr-link" className="font-mono text-xs text-primary">
                    PR#{run.prNumber ?? "?"}
                  </span>
                )}
                <span className="ml-auto flex items-center gap-3 text-muted-foreground text-xs">
                  {duration && <span>{duration}</span>}
                  {run.totalCost && Number(run.totalCost) > 0 && (
                    <span className="font-mono">${Number(run.totalCost).toFixed(4)}</span>
                  )}
                  {run.actorUsername && <span>@{run.actorUsername}</span>}
                  <span>{new Date(run.createdAt).toLocaleString()}</span>
                </span>
              </div>
            </Link>
          );
        })}
        {total === 0 && (
          <p className="text-muted-foreground py-8 text-center text-sm">
            {activeStatus ? `No ${activeStatus} runs.` : "No runs yet."}
          </p>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-sm" data-testid="runs-pagination">
          <span className="text-muted-foreground">
            Page {page} of {totalPages} · {total} runs
          </span>
          <span className="flex gap-2">
            {page > 1 && (
              <Link
                href={href(activeStatus, page - 1)}
                className="rounded-md border px-3 py-1 hover:bg-muted/40"
              >
                Previous
              </Link>
            )}
            {page < totalPages && (
              <Link
                href={href(activeStatus, page + 1)}
                className="rounded-md border px-3 py-1 hover:bg-muted/40"
              >
                Next
              </Link>
            )}
          </span>
        </div>
      )}
    </div>
  );
}
