// DevOrbyx TS contracts — shapes shared between web and api.
// Placeholder types below; evolve as real contracts land. The Python agent is
// INDEPENDENT of this package — it mirrors its own Pydantic schemas in apps/agent/app/schemas
// and its HTTP surface is defined by packages/contracts/openapi/agent-service.openapi.yaml.

/** Append-only audit event (mirrors Postgres agent_event_logs). */
export interface RunEvent {
  runId: string;
  eventType: string; // e.g. PLAN_GENERATED | GATE_PASSED | BUDGET_PAUSED
  timestamp: string;
  summary: string;
  actorId?: string;
  costDelta?: number;
}

/** Deterministic replay snapshot (mirrors Postgres run_snapshots). */
export interface RunSnapshot {
  eventId: string;
  runId: string;
  stepNumber: number;
  repoCommitSha: string;
  modelName: string;
  retrievedChunks: { text: string; path: string; score: number }[];
}

/** AI work plan proposed before execution (Gate 1 intent check input). */
export interface WorkPlan {
  goal: string;
  touchedFiles: string[];
  plannedLinesChanged: number;
  testStrategy: string;
}
