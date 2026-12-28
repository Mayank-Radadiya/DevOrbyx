"use client";

import { useActionState, useCallback, useOptimistic, useState, startTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, HelpCircle, Loader2, RefreshCw, X } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { RunStatusBadge } from "@/components/runs/run-status-badge";
import { RunEventFeed } from "@/components/runs/run-event-feed";
import { ContextSnapshots, type SnapshotView } from "@/components/runs/context-snapshots";
import { useRunEvents, type RunEvent } from "@/lib/hooks/use-run-events";
import type { CostEstimate } from "@/lib/cost-estimator";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Textarea } from "@/components/ui/textarea";
import { toastManager } from "@/components/ui/toast";
import { AiReviewSummary } from "@/components/repos/ai-review-summary";
import { postCancelRun, postMarkResolved } from "@/lib/runs/conflict-actions";
import type { PreflightFinding } from "@devorbyx/shared-types";

export interface RunPlanStep {
  id: string;
  description: string;
  files?: string[];
  estimatedLines?: number;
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

export interface TestResultView {
  /** true = exit 0, false = failed/timed out, null = unknown */
  passed: boolean | null;
  output: string;
}

export interface TestingResultsView {
  lint?: TestResultView | null;
  test?: TestResultView | null;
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
  /** Task 182: pre-flight style/convention findings from runs.preflight_review. */
  preflightReview?: PreflightFinding[] | null;
  modelName: string | null;
  totalCost: string | number | null;
  branchName: string | null;
  prUrl?: string | null;
  prNumber?: number | null;
  previewUrl?: string | null;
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
  remainingBudget?: number | null;
  /** Task 98: latest lint/test runs pulled from agent_event_logs (tests_run). */
  testResults?: TestingResultsView | null;
  /** Task 182: pre-flight findings; falls back to initialRun.preflightReview. */
  preflightReview?: PreflightFinding[] | null;
  initialEvents?: RunEvent[];
}

const ACTIVE_ROLES = new Set(["owner", "maintainer", "contributor"]);
const DECIDER_ROLES = new Set(["owner", "maintainer"]);

/** Task 184: parses the CONFLICT_FILES::<json>::<msg> encoding (garbage → []). */
function parseConflictFiles(reason: string | null | undefined): string[] {
  const PREFIX = "CONFLICT_FILES::";
  if (!reason?.startsWith(PREFIX)) return [];
  try {
    const parsed: unknown = JSON.parse(reason.slice(PREFIX.length).split("::", 1)[0]);
    return Array.isArray(parsed) ? parsed.filter((f): f is string => typeof f === "string") : [];
  } catch {
    return [];
  }
}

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
  remainingBudget = null,
  testResults = null,
  preflightReview = null,
  initialEvents = [],
}: RunReviewViewProps) {
  const { events, connected, loading } = useRunEvents(
    orgId,
    repoId,
    runId,
    initialRun.status,
    initialEvents
  );
  const router = useRouter();
  const [run, setRun] = useState<RunDetail>(initialRun);
  const [busy, setBusy] = useState<string | null>(null);
  const [steerInstruction, setSteerInstruction] = useState("");
  const [detailTab, setDetailTab] = useState<"activity" | "snapshots">("activity");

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

  // Task 71: optimistic status — flips immediately on click, reverted
  // automatically if the server action errors.
  const [optimisticStatus, setOptimisticStatus] = useOptimistic(
    run.status,
    (_current: string, next: string) => next
  );
  const status = optimisticStatus;

  // Task 71: useActionState-driven decisions with inline Zod/API errors.
  const [decisionState, decisionAction, decisionPending] = useActionState(
    async (
      _prev: { action: "approve" | "reject"; error?: string } | null,
      formData: FormData
    ): Promise<{ action: "approve" | "reject"; error?: string } | null> => {
      const action = formData.get("action") === "reject" ? "reject" : "approve";
      const reason = String(formData.get("reason") ?? "");
      startTransition(() => setOptimisticStatus(action === "approve" ? "approved" : "rejected"));
      try {
        const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs/${runId}/${action}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(action === "reject" ? { reason: reason || undefined } : {}),
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          details?: Record<string, string[]>;
        };
        if (!res.ok) {
          const fieldErrors = data.details
            ? Object.values(data.details).flat().filter(Boolean).join(", ")
            : "";
          return {
            action,
            error: [data.error, fieldErrors].filter(Boolean).join(": ") || `HTTP ${res.status}`,
          };
        }
        toastManager.add({ title: `Run ${action}d`, type: "success" });
        await refresh();
        return null;
      } catch (err) {
        return { action, error: err instanceof Error ? err.message : "Network error" };
      }
    },
    null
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

  const awaiting = status === "awaiting_approval";
  const autoRejected = status === "auto_rejected";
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
  const testFailed = status === "test_failed";
  const budgetPaused = status === "paused_budget_exceeded";
  const rogueRollback = status === "paused_rogue_agent_rollback";
  const awaitingClarification = status === "paused_awaiting_clarification";
  const canAnswer = ACTIVE_ROLES.has(userRole);
  const [clarificationAnswer, setClarificationAnswer] = useState("");

  const submitClarification = useCallback(async () => {
    if (!clarificationAnswer.trim()) return;
    setBusy("answer");
    try {
      const res = await fetch(`/api/runs/${runId}/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answer: clarificationAnswer.trim() }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toastManager.add({
          title: "Failed to submit answer",
          description: data.error,
          type: "error",
        });
        return;
      }
      toastManager.add({
        title: "Answer submitted",
        description: "Agent execution resumed.",
        type: "success",
      });
      setClarificationAnswer("");
      setTimeout(() => void refresh(), 3000);
    } finally {
      setBusy(null);
    }
  }, [runId, clarificationAnswer, refresh]);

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

  const conflictPaused = status === "paused_conflict_handoff";
  const conflictFiles = parseConflictFiles(run.rejectionReason);

  const markResolved = useCallback(async () => {
    setBusy("resolve-conflict");
    try {
      const result = await postMarkResolved(fetch, orgId, repoId, runId);
      if (!result.ok) {
        toastManager.add({
          title: "Mark resolved failed",
          description: result.error,
          type: "error",
        });
        return;
      }
      toastManager.add({ title: "Conflict marked resolved", type: "success" });
      setTimeout(() => void refresh(), 4000);
    } finally {
      setBusy(null);
    }
  }, [orgId, repoId, runId, refresh]);

  const cancelRun = useCallback(async () => {
    setBusy("cancel");
    try {
      const result = await postCancelRun(fetch, orgId, repoId, runId);
      if (!result.ok) {
        toastManager.add({ title: "Cancel failed", description: result.error, type: "error" });
        return;
      }
      toastManager.add({ title: "Run cancelled", type: "success" });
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
        {run.previewUrl && (
          <a
            href={run.previewUrl}
            target="_blank"
            rel="noreferrer"
            data-testid="run-preview-link"
            className="text-xs font-mono text-primary underline-offset-2 hover:underline"
          >
            Preview: [click to test] ↗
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
          {remainingBudget != null && (
            <span
              data-testid="run-remaining-budget"
              className={
                costEstimate.totalMaxUsd > remainingBudget
                  ? "font-mono font-semibold text-destructive"
                  : "font-mono"
              }
            >
              remaining budget: ${remainingBudget.toFixed(2)}
              {costEstimate.totalMaxUsd > remainingBudget && " — estimate exceeds remaining budget"}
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

      <div className="flex gap-1 border-b" role="tablist" aria-label="Run detail views">
        {(
          [
            ["activity", "Live Activity"],
            ["snapshots", "Context Snapshots"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={detailTab === key}
            onClick={() => setDetailTab(key)}
            className={`rounded-t-md px-3 py-1.5 text-sm font-medium ${
              detailTab === key
                ? "border-b-2 border-primary text-primary"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {detailTab === "activity" ? (
        <RunEventFeed
          events={events}
          connected={connected}
          loading={loading}
          className="max-h-96"
        />
      ) : (
        <ContextSnapshots snapshots={snapshots} repoFullName={repoFullName} />
      )}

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
                  {/* Task 71: per-step estimate from the generated plan. */}
                  {typeof step.estimatedLines === "number" && (
                    <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-muted-foreground text-[10px]">
                      ~{step.estimatedLines} lines
                    </span>
                  )}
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

      {status === "testing" && (
        <Card data-testid="testing-section">
          <CardHeader>
            <CardTitle className="text-base">Testing</CardTitle>
            <CardDescription>Lint and test commands are running in the sandbox…</CardDescription>
          </CardHeader>
        </Card>
      )}

      {(testResults?.lint || testResults?.test) && status !== "testing" && (
        <Card data-testid="testing-section">
          <CardHeader>
            <CardTitle className="text-base">Testing</CardTitle>
            <CardDescription>Latest lint/test runs from this run&apos;s sandbox.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {(["lint", "test"] as const).map((kind) => {
              const r = testResults?.[kind];
              if (!r && kind === "lint" && !testResults?.test) return null;
              return (
                <div key={kind} className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                        r?.passed === true
                          ? "bg-emerald-500/15 text-emerald-600"
                          : r?.passed === false
                            ? "bg-destructive/15 text-destructive"
                            : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {kind} {r?.passed === true ? "pass" : r?.passed === false ? "fail" : "n/a"}
                    </span>
                    <span className="text-muted-foreground text-xs capitalize">{kind}</span>
                  </div>
                  {r?.output ? (
                    <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded bg-muted/50 p-2 font-mono text-[11px]">
                      {r.output}
                    </pre>
                  ) : null}
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* Task 182: AI Review card sits below Testing; live refresh wins over initial. */}
      <AiReviewSummary findings={run.preflightReview ?? preflightReview ?? null} />

      {awaitingClarification && (
        <Alert
          data-testid="clarification-alert"
          className="border-amber-500/50 bg-amber-500/10 dark:bg-amber-950/20"
        >
          <HelpCircle className="size-4 text-amber-500" />
          <AlertTitle className="text-base font-semibold text-amber-700 dark:text-amber-400">
            Agent Needs Clarification
          </AlertTitle>
          <AlertDescription className="mt-2 space-y-4">
            <div className="rounded-md border border-amber-500/20 bg-background/80 p-3 font-medium text-foreground text-sm">
              {run.rejectionReason || "The agent paused execution and requested clarification."}
            </div>
            <div className="space-y-3">
              <Textarea
                value={clarificationAnswer}
                onChange={(e) => setClarificationAnswer(e.target.value)}
                placeholder="Provide clarification to resume execution…"
                disabled={!canAnswer || busy !== null}
                rows={3}
                data-testid="clarification-answer-input"
                className="bg-background"
              />
              <div className="flex justify-end">
                <Button
                  onClick={() => void submitClarification()}
                  disabled={!canAnswer || !clarificationAnswer.trim() || busy !== null}
                  data-testid="submit-clarification-btn"
                >
                  {busy === "answer" ? (
                    <>
                      <Loader2 className="mr-2 size-4 animate-spin" />
                      Submitting…
                    </>
                  ) : (
                    "Submit Answer & Resume"
                  )}
                </Button>
              </div>
            </div>
          </AlertDescription>
        </Alert>
      )}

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

      {conflictPaused && (
        <Alert variant="destructive" data-testid="run-conflict-alert">
          <AlertTitle>Merge conflict — your move</AlertTitle>
          <AlertDescription className="space-y-2">
            <span>
              Auto-rebase could not merge the base into {run.branchName}. Resolve locally, then mark
              resolved.
            </span>
            {conflictFiles.length > 0 && (
              <ul className="list-disc pl-4 font-mono text-xs" data-testid="run-conflict-files">
                {conflictFiles.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            )}
            <pre className="overflow-auto whitespace-pre-wrap rounded bg-muted/50 p-2 font-mono text-[11px]">
              {`git fetch origin
git checkout ${run.branchName ?? "<ai-branch>"}
git merge origin/main  # resolve conflicts, then git push`}
            </pre>
            <div className="flex gap-2">
              {DECIDER_ROLES.has(userRole) && (
                <Button size="sm" onClick={() => void markResolved()} disabled={busy !== null}>
                  {busy === "resolve-conflict" ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    "Mark resolved"
                  )}
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={() => void cancelRun()}
                disabled={busy !== null}
              >
                Cancel run
              </Button>
            </div>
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

      {testFailed && DECIDER_ROLES.has(userRole) && (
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
        <form
          action={decisionAction}
          className="flex flex-wrap items-start gap-3"
          data-testid="run-decision-form"
        >
          <div className="space-y-1">
            <input type="hidden" name="action" value="approve" />
            <Button type="submit" disabled={decisionPending}>
              {decisionPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Check className="size-4" />
              )}
              <span>Approve plan</span>
            </Button>
            {decisionState?.action === "approve" && decisionState.error && (
              <p data-testid="approve-error" className="max-w-xs text-xs text-destructive">
                {decisionState.error}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <input type="hidden" name="action" value="reject" />
            <input type="hidden" name="reason" value="" />
            <Button type="submit" variant="outline" disabled={decisionPending}>
              {decisionPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <X className="size-4" />
              )}
              <span>Reject</span>
            </Button>
            {decisionState?.action === "reject" && decisionState.error && (
              <p data-testid="reject-error" className="max-w-xs text-xs text-destructive">
                {decisionState.error}
              </p>
            )}
          </div>
        </form>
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
                {h.editorUserId ? ` — ${h.editorUserId.slice(0, 8)}` : ""}
                {h.comment ? ` — ${h.comment}` : ""}
              </p>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
