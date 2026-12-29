import type { DiffEvidenceProps } from "@/components/redesign/diff-evidence";

/** A run returned by the workspace overview, with evidence only when supplied. */
export interface RecentRun {
  id: string;
  status: string;
  createdAt: string;
  repoId: string;
  issueTitle: string | null;
  proposal?: {
    scope: string;
    diff?: DiffEvidenceProps;
    reviewer?: string;
    estimate?: string;
  };
  nextStep?: string;
  elapsed?: string;
  settledSpend?: string;
  policyStop?: string;
}

const activeStatuses = new Set([
  "plan_generating",
  "plan_generated",
  "gate_a_checking",
  "approved",
  "sandbox_provisioning",
  "executing",
  "gate_b_checking",
  "testing",
  "pr_opening",
  "sandbox_teardown",
]);

const blockedStatuses = new Set([
  "auto_rejected",
  "paused_rogue_agent_rollback",
  "paused_budget_exceeded",
]);

/** Selects active workflow stages and keeps approvals ordered by creation time. */
export function groupOverviewRuns(runs: RecentRun[]) {
  return {
    waiting: runs
      .filter((run) => run.status === "awaiting_approval")
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    running: runs.filter((run) => activeStatuses.has(run.status)),
    blocked: runs.filter((run) => blockedStatuses.has(run.status) || run.policyStop),
  };
}

/** Formats a supplied timestamp consistently across server and browser. */
export function formatOverviewDate(date: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(new Date(date));
}

/** Returns the existing review destination for this run. */
export function overviewRunHref(slug: string, run: RecentRun) {
  return `/dashboard/${slug}/repos/${run.repoId}/runs/${run.id}`;
}
