import type { BadgeProps } from "@/components/ui/badge";

/**
 * Canonical presentation metadata for all 23 `runs.status` enum values.
 * Single source of truth for run status badges across the app.
 */

type RunStatus =
  | "queued"
  | "plan_generating"
  | "plan_generated"
  | "gate_a_checking"
  | "auto_rejected"
  | "awaiting_approval"
  | "rejected"
  | "approved"
  | "sandbox_provisioning"
  | "executing"
  | "paused_budget_exceeded"
  | "gate_b_checking"
  | "paused_rogue_agent_rollback"
  | "paused_awaiting_clarification"
  | "paused_conflict_handoff"
  | "testing"
  | "test_failed"
  | "pr_opening"
  | "pr_opened"
  | "sandbox_teardown"
  | "completed"
  | "cancelled"
  | "human_takeover";

export type RunStatusVariant = NonNullable<BadgeProps["variant"]>;

interface StatusMeta {
  label: string;
  variant: RunStatusVariant;
}

const STATUS_META: Record<RunStatus, StatusMeta> = {
  // Terminal failures / rollback states → destructive
  rejected: { label: "Rejected", variant: "destructive" },
  auto_rejected: { label: "Auto-rejected", variant: "destructive" },
  test_failed: { label: "Test failed", variant: "destructive" },
  paused_rogue_agent_rollback: { label: "Rogue agent — rolled back", variant: "destructive" },

  // Active execution → default
  executing: { label: "Executing", variant: "default" },
  testing: { label: "Testing", variant: "default" },
  pr_opened: { label: "PR opened", variant: "default" },

  // Queued / waiting / paused / teardown → secondary
  queued: { label: "Queued", variant: "secondary" },
  plan_generating: { label: "Generating plan", variant: "secondary" },
  gate_a_checking: { label: "Gate A checking", variant: "secondary" },
  awaiting_approval: { label: "Awaiting approval", variant: "secondary" },
  sandbox_provisioning: { label: "Provisioning sandbox", variant: "secondary" },
  pr_opening: { label: "Opening PR", variant: "secondary" },
  sandbox_teardown: { label: "Tearing down sandbox", variant: "secondary" },
  paused_budget_exceeded: { label: "Paused — budget exceeded", variant: "secondary" },
  paused_awaiting_clarification: { label: "Paused — needs clarification", variant: "secondary" },
  paused_conflict_handoff: { label: "Paused — merge conflict", variant: "secondary" },
  cancelled: { label: "Cancelled", variant: "secondary" },
  human_takeover: { label: "Human takeover", variant: "secondary" },

  // Stable / neutral states → outline
  plan_generated: { label: "Plan generated", variant: "outline" },
  gate_b_checking: { label: "Gate B checking", variant: "outline" },
  approved: { label: "Approved", variant: "outline" },
  completed: { label: "Completed", variant: "outline" },
};

const FALLBACK: StatusMeta = { label: "Unknown", variant: "outline" };

export function getRunStatusMeta(status: string): StatusMeta {
  return STATUS_META[status as RunStatus] ?? FALLBACK;
}
