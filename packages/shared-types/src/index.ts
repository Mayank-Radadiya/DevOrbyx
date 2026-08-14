/**
 * Shared TypeScript type definitions for DevOrbyx.
 * Used across @devorbyx/web, @devorbyx/sse-relay, and other TS workspace packages.
 */

export interface HealthResponse {
  status: "ok" | "error" | "healthy_fallback";
  service?: string;
  timestamp?: string;
  redis?: string;
  environment?: string;
  details?: Record<string, unknown>;
}

export type UserRole = "owner" | "maintainer" | "contributor" | "viewer";

export type RunStatus =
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
  | "testing"
  | "test_failed"
  | "pr_opening"
  | "pr_opened"
  | "sandbox_teardown"
  | "completed"
  | "cancelled"
  | "human_takeover";

export type IssueDifficulty = "easy" | "medium" | "hard";

export interface IssueTriageSummary {
  type: "bug" | "feature" | "chore" | "documentation";
  difficulty: IssueDifficulty;
  likely_files: string[];
  confidence: number;
}

export interface AgentEvent {
  id: string;
  run_id: string;
  timestamp: string;
  event_type: string;
  summary_text: string;
  actor_id?: string | null;
  cost_delta?: number;
}

export interface SSEMessage<T = unknown> {
  event: string;
  data: T;
  timestamp: string;
}
