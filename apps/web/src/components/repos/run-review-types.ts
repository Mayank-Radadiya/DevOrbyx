import type { DiffEvidenceProps } from "@/components/redesign/diff-evidence";
import type { SnapshotView } from "@/components/runs/context-snapshots";
import type { CostEstimate } from "@/lib/cost-estimator";
import type { RunEvent } from "@/lib/hooks/use-run-events";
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
    gateBViolations?: GateAViolation[];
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
  updatedAt?: string;
  prUrl?: string | null;
  prNumber?: number | null;
  previewUrl?: string | null;
}

export interface RunReviewMetadata {
  runsHref: string;
  createdAt: string;
  actorUsername: string | null;
  approvedByUserId?: string | null;
}

export interface RunReviewViewProps {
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
  metadata?: RunReviewMetadata;
  monthlySpend?: { spent: number; cap: number } | null;
  /** Only persisted, authorized source hunks belong in this viewer. */
  diffs?: readonly DiffEvidenceProps[];
}
