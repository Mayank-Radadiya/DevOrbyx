"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, RefreshCw, X } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { RunStatusBadge } from "@/components/runs/run-status-badge";
import { RunEventFeed } from "@/components/runs/run-event-feed";
import { ContextSnapshots, type SnapshotView } from "@/components/runs/context-snapshots";
import { useRunEvents } from "@/lib/hooks/use-run-events";
import type { CostEstimate } from "@/lib/cost-estimator";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Textarea } from "@/components/ui/textarea";
import { toastManager } from "@/components/ui/toast";

export interface RunPlanStep {
  id: string;
  description: string;
  files?: string[];
  estimatedCost?: number;
  status?: string;
}

export interface GateAViolation {
  code: string;
  message: string;
  pattern?: string;
  file_path?: string;
  estimated?: number;
  limit?: number;
}

export interface RunDetail {
  id: string;
  status: string;
  issueId: string | null;
  plan: {
    summary?: string;
    steps?: RunPlanStep[];
    testingStrategy?: string;
    estimatedTotalFiles?: number;
    estimatedTotalLines?: number;
    confidence?: number;
    gateAViolations?: GateAViolation[];
  } | null;
  planEditHistory: Array<{
    timestamp: string;
    editorUserId: string;
    comment?: string;
  }> | null;
  rejectionReason: string | null;
  modelName: string | null;
  totalCost: string | number | null;
  branchName: string | null;
  prUrl?: string | null;
  prNumber?: number | null;
}

interface RunReviewViewProps {
  orgId: string;
  repoId: string;
  runId: string;
  initialRun: RunDetail;
  /** Org role of the viewing user; gates action visibility (server still enforces). */
  userRole: "owner" | "maintainer" | "contributor" | "viewer";
  repoFullName?: string;
  snapshots?: SnapshotView[];
  costEstimate?: CostEstimate | null;
}

const ACTIVE_ROLES = new Set(["owner", "maintainer", "contributor"]);
const DECIDER_ROLES = new Set(["owner", "maintainer"]);

/**
 * Task 71 — Work Plan Review UI. Shows the generated plan while a run is
 * `awaiting_approval` and lets Maintainers approve/reject (Task 70) or any
 * active member steer the plan in natural language (Task 69).
 */
export function RunReviewView({
  orgId,
  repoId,
  runId,
  initialRun,
  userRole,
  repoFullName = "",
  snapshots = [],
  costEstimate = null,
}: RunReviewViewProps) {
  const { events, connected } = useRunEvents(orgId, repoId, runId);
  const router = useRouter();
  const [run, setRun] = useState<RunDetail>(initialRun);
  const [busy, setBusy] = useState<string | null>(null);
  const [steerInstruction, setSteerInstruction] = useState("");

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs/${runId}`, {
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as { run: RunDetail };
      setRun(data.run);
      router.refresh();
    }
  }, [orgId, repoId, runId, router]);

  const act = useCallback(
    async (action: "approve" | "reject", body?: Record<string, unknown>) => {
      setBusy(action);
      try {
        const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs/${runId}/${action}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body ?? {}),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) {
          toastManager.add({ title: "Action failed", description: data.error, type: "error" });
          return;
        }
        await refresh();
        toastManager.add({ title: `Run ${action}d`, type: "success" });
      } finally {
        setBusy(null);
      }
    },
    [orgId, repoId, runId, refresh]
  );

  const steer = useCallback(async () => {
    if (!steerInstruction.trim()) return;
    setBusy("steer");
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs/${runId}/plan/edit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instruction: steerInstruction.trim() }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toastManager.add({ title: "Steering failed", description: data.error, type: "error" });
        return;
      }
      setSteerInstruction("");
      toastManager.add({
        title: "Regenerating plan",
        description: "The agent is rewriting the plan with your steering.",
        type: "success",
      });
      // Poll once after a short delay so the reviewer sees the fresh plan.
      setTimeout(() => void refresh(), 4000);
    } finally {
      setBusy(null);
    }
  }, [orgId, repoId, runId, steerInstruction, refresh]);

  const regenerate = useCallback(async () => {
    setBusy("regen");
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs/${runId}/plan/regenerate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toastManager.add({
          title: "Regeneration failed",
          description: data.error,
          type: "error",
        });
        return;
      }
      toastManager.add({
        title: "Regenerating plan",
        description: "The agent is rewriting the plan; Gate A will re-check it.",
        type: "success",
      });
      setTimeout(() => void refresh(), 4000);
    } finally {
      setBusy(null);
    }
  }, [orgId, repoId, runId, refresh]);

  const awaiting = run.status === "awaiting_approval";
  const autoRejected = run.status === "auto_rejected";
  const canDecide = awaiting && DECIDER_ROLES.has(userRole);
  const canRerun = DECIDER_ROLES.has(userRole) && run.issueId !== null;

  const rerun = useCallback(async () => {
    setBusy("rerun");
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs/${runId}/rerun`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = (await res.json()) as { error?: string; runId?: string };
      if (!res.ok || !data.runId) {
        toastManager.add({ title: "Rerun failed", description: data.error, type: "error" });
        return;
      }
      toastManager.add({ title: "Rerun started", type: "success" });
      const parts = window.location.pathname.split("/");
      window.location.href = `${parts.slice(0, -1).join("/")}/${data.runId}`;
    } finally {
      setBusy(null);
    }
  }, [orgId, repoId, runId]);

  const canSteer = (awaiting || autoRejected) && ACTIVE_ROLES.has(userRole);
  const testFailed = run.status === "test_failed";
  const budgetPaused = run.status === "paused_budget_exceeded";
  const rogueRollback = run.status === "paused_rogue_agent_rollback";

  const resumeBudget = useCallback(async () => {
    setBusy("resume-budget");
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs/${runId}/resume-budget`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toastManager.add({ title: "Resume failed", description: data.error, type: "error" });
        return;
      }
      toastManager.add({ title: "Budget resumed", type: "success" });
      setTimeout(() => void refresh(), 4000);
    } finally {
      setBusy(null);
    }
  }, [orgId, repoId, runId, refresh]);

  const retryTests = useCallback(async () => {
    setBusy("retry");
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs/${runId}/retry-tests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toastManager.add({ title: "Retry failed", description: data.error, type: "error" });
        return;
      }
      toastManager.add({ title: "Re-running tests", type: "success" });
      setTimeout(() => void refresh(), 4000);
    } finally {
      setBusy(null);
    }
  }, [orgId, repoId, runId, refresh]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <RunStatusBadge status={run.status} />
        {run.modelName && (
          <span className="text-muted-foreground text-xs font-mono">model: {run.modelName}</span>
        )}
        {run.branchName && (
          <span className="text-muted-foreground text-xs font-mono">branch: {run.branchName}</span>
        )}
        {run.prUrl && (
          <a
            href={run.prUrl}
            target="_blank"
            rel="noreferrer"
            data-testid="run-pr-link"
            className="text-xs font-mono text-primary underline-offset-2 hover:underline"
          >
            PR#{run.prNumber ?? "?"} ↗
          </a>
        )}
      </div>

      {costEstimate && costEstimate.totalMaxUsd > 0 && (
        <div
          data-testid="run-cost-estimate"
          className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-border/60 bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
        >
          <span className="font-mono">
            Estimated cost: ${costEstimate.totalMinUsd.toFixed(2)} – $
            {costEstimate.totalMaxUsd.toFixed(2)}
          </span>
          <span className="font-mono">model: {costEstimate.model}</span>
          {run.totalCost && Number(run.totalCost) > 0 && (
            <span className="font-mono" data-testid="run-total-cost">
              spent so far: ${Number(run.totalCost).toFixed(4)}
            </span>
          )}
        </div>
      )}

      {run.status === "rejected" && run.rejectionReason && (
        <Alert variant="destructive">
          <X className="size-4" />
          <AlertTitle>Plan rejected</AlertTitle>
          <AlertDescription>{run.rejectionReason}</AlertDescription>
        </Alert>
      )}

      {autoRejected && (run.plan?.gateAViolations?.length ?? 0) > 0 && (
        <Alert variant="destructive">
          <X className="size-4" />
          <AlertTitle>Auto-rejected by Gate A</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {run.plan!.gateAViolations!.map((v, i) => (
                <li key={i}>{v.message}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      <RunEventFeed events={events} connected={connected} className="max-h-96" />
      <ContextSnapshots snapshots={snapshots} repoFullName={repoFullName} />

      <Card>
        <CardHeader>
          <CardTitle>Work Plan</CardTitle>
          <CardDescription>{run.plan?.summary || "No plan generated yet."}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ol className="space-y-2">
            {(run.plan?.steps ?? []).map((step, i) => (
              <li key={step.id ?? i} className="rounded-lg border border-border/60 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium text-sm text-foreground">
                      {i + 1}. {step.description}
                    </p>
                    {step.files && step.files.length > 0 && (
                      <p className="mt-1 text-muted-foreground font-mono text-xs">
                        {step.files.join(", ")}
                      </p>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ol>

          {run.plan?.testingStrategy && (
            <div className="rounded-lg bg-muted/50 p-3">
              <p className="font-medium text-xs text-muted-foreground uppercase tracking-wide">
                Testing Strategy
              </p>
              <p className="mt-1 text-sm text-foreground">{run.plan.testingStrategy}</p>
            </div>
          )}

          <div className="flex flex-wrap gap-4 text-muted-foreground text-xs">
            <span>~{run.plan?.estimatedTotalFiles ?? 0} files</span>
            <span>~{run.plan?.estimatedTotalLines ?? 0} lines</span>
            {typeof run.plan?.confidence === "number" && (
              <span>confidence {(run.plan.confidence * 100).toFixed(0)}%</span>
            )}
          </div>
        </CardContent>
      </Card>

      {budgetPaused && (
        <Alert variant="destructive">
          <AlertTitle>Run paused — budget cap exceeded</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>Spending hit the configured cap. Resume to continue this run.</span>
            {DECIDER_ROLES.has(userRole) && (
              <Button size="sm" onClick={() => void resumeBudget()} disabled={busy !== null}>
                {busy === "resume-budget" ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  "Resume budget"
                )}
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      {rogueRollback && (
        <Alert variant="destructive">
          <AlertTitle>Gate B blocked these changes</AlertTitle>
          <AlertDescription>
            The diff violated repo guardrails and was rolled back automatically. Use “Rerun from
            issue” with a narrowed scope, or adjust guardrails before retrying.
          </AlertDescription>
        </Alert>
      )}

      {testFailed && run.rejectionReason && (
        <Alert variant="destructive">
          <X className="size-4" />
          <AlertTitle>Tests failed</AlertTitle>
          <AlertDescription>
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap font-mono text-xs">
              {run.rejectionReason}
            </pre>
          </AlertDescription>
        </Alert>
      )}

      {awaiting && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Steer the plan</CardTitle>
            <CardDescription>
              Describe what to change; the agent regenerates the plan before you decide.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Textarea
              value={steerInstruction}
              onChange={(e) => setSteerInstruction(e.target.value)}
              placeholder="e.g. Skip the database migration; keep changes inside src/services only."
              maxLength={2000}
              disabled={!canSteer || busy !== null}
            />
            <Button onClick={() => void steer()} disabled={!canSteer || busy !== null}>
              {busy === "steer" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <RefreshCw className="size-4" />
              )}
              <span>Regenerate with steering</span>
            </Button>
          </CardContent>
        </Card>
      )}

      {autoRejected && ACTIVE_ROLES.has(userRole) && (
        <Button onClick={() => void regenerate()} disabled={busy !== null}>
          {busy === "regen" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <RefreshCw className="size-4" />
          )}
          <span>Regenerate Plan</span>
        </Button>
      )}

      {testFailed && ACTIVE_ROLES.has(userRole) && (
        <Button onClick={() => void retryTests()} disabled={busy !== null}>
          {busy === "retry" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <RefreshCw className="size-4" />
          )}
          <span>Retry tests</span>
        </Button>
      )}

      {canRerun && !awaiting && !autoRejected && (
        <Button variant="outline" onClick={() => void rerun()} disabled={busy !== null}>
          {busy === "rerun" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <RefreshCw className="size-4" />
          )}
          <span>Rerun from issue</span>
        </Button>
      )}

      {canDecide && (
        <div className="flex gap-3">
          <Button onClick={() => void act("approve")} disabled={busy !== null}>
            {busy === "approve" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Check className="size-4" />
            )}
            <span>Approve plan</span>
          </Button>
          <Button variant="outline" onClick={() => void act("reject", {})} disabled={busy !== null}>
            {busy === "reject" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <X className="size-4" />
            )}
            <span>Reject</span>
          </Button>
        </div>
      )}

      {(run.planEditHistory?.length ?? 0) > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Edit history</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {run.planEditHistory!.map((h, i) => (
              <p key={i} className="text-muted-foreground text-xs">
                <span className="font-mono">{new Date(h.timestamp).toLocaleString()}</span>
                {h.comment ? ` — ${h.comment}` : ""}
              </p>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
