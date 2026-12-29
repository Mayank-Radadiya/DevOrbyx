import { badgeVariants } from "@/components/ui/badge-variants";
import type { RunEvent } from "@/lib/hooks/use-run-events";
import { getRunStatusMeta } from "@/lib/runs/status-meta";
import { cn } from "@/lib/utils";
import type { DiffEvidenceProps } from "./diff-evidence";
import { MemberInspector, SimulationInspector } from "./run-track-data";

export const runSteps = [
  "Trigger", "Draft Plan", "Gate 1 Intent", "Approval", "Sandbox", "Gate 2 Outcome", "PR Created",
] as const;

export type StepState =
  | "passed"
  | "queued"
  | "waiting"
  | "paused"
  | "blocked"
  | "running"
  | "unknown"
  | "unreached";

export interface StepEvidence {
  title: string;
  description?: string;
  fields?: readonly { label: string; value: string; code?: boolean }[];
  diff?: DiffEvidenceProps;
}

export interface TrackStep {
  state: StepState;
  statusLabel?: string;
  evidence?: StepEvidence;
}

type Summary = {
  mode: "summary";
  status: string;
  prUrl?: string | null;
  prNumber?: number | null;
  className?: string;
};

type Member = {
  mode: "member";
  run: { id: string; status: string; prUrl?: string | null; prNumber?: number | null };
  events?: readonly Pick<RunEvent, "run_id" | "event_type" | "summary_text" | "timestamp">[];
  snapshots?: readonly { stepNumber: number }[];
  evidence?: Partial<Record<(typeof runSteps)[number], StepEvidence>>;
  className?: string;
};

export type RunTrackProps = Summary | Member | { mode: "simulation"; className?: string };

type StageMarker = readonly [index: number, state: StepState];

const statusStages: Readonly<Partial<Record<string, StageMarker>>> = {
  queued: [0, "queued"],
  plan_generating: [1, "running"],
  plan_generated: [1, "passed"],
  gate_a_checking: [2, "running"],
  auto_rejected: [2, "blocked"],
  awaiting_approval: [3, "waiting"],
  rejected: [3, "blocked"],
  approved: [3, "passed"],
  sandbox_provisioning: [4, "running"],
  executing: [4, "running"],
  paused_budget_exceeded: [4, "blocked"],
  paused_awaiting_clarification: [4, "paused"],
  paused_conflict_handoff: [4, "paused"],
  testing: [4, "running"],
  test_failed: [4, "blocked"],
  gate_b_checking: [5, "running"],
  paused_rogue_agent_rollback: [5, "blocked"],
  pr_opening: [6, "running"],
  pr_opened: [6, "passed"],
};

const eventStages: Readonly<Partial<Record<string, StageMarker>>> = {
  plan_generated: [1, "passed"],
  plan_regenerated: [1, "passed"],
  gate_a_passed: [2, "passed"],
  gate_a_rejected: [2, "blocked"],
  sandbox_provisioned: [4, "running"],
  agent_step: [4, "running"],
  agent_loop_completed: [4, "running"],
  gate_b_passed: [5, "passed"],
  gate_b_rejected: [5, "blocked"],
  pr_created: [6, "passed"],
};

/** Adapts authorized snapshots and canonical events without filling gaps in the record. */
export function adaptMemberRun({ run, events = [], snapshots = [], evidence }: Member) {
  const steps: TrackStep[] = runSteps.map((name) => ({ state: "unknown", evidence: evidence?.[name] }));
  const mark = (index: number, state: StepState, description?: string, status?: string) => {
    const previous = steps[index];
    steps[index] = {
      state,
      statusLabel: status?.startsWith("paused_") ? getRunStatusMeta(status).label : undefined,
      evidence: evidence?.[runSteps[index]] ?? (description
        ? { title: runSteps[index], description }
        : previous.state === state ? previous.evidence : undefined),
    };
  };

  mark(0, "passed");
  if (snapshots.some(({ stepNumber }) => stepNumber === 0)) mark(1, "passed");
  if (snapshots.some(({ stepNumber }) => stepNumber > 0)) mark(4, "running");
  let current = steps.findLastIndex((step) => step.state !== "unknown");
  for (const event of events.toSorted((a, b) => a.timestamp.localeCompare(b.timestamp))) {
    if (event.run_id !== run.id) continue;
    const eventStatus = event.summary_text.split(" — ", 1)[0];
    const table = event.event_type === "status_changed" ? statusStages : eventStages;
    const key = event.event_type === "status_changed" ? eventStatus : event.event_type;
    const marker = Object.hasOwn(table, key) ? table[key] : undefined;
    if (!marker) continue;
    const [index, state] = marker;
    if (event.event_type === "status_changed") {
      mark(index, state, getRunStatusMeta(eventStatus).label, eventStatus);
    } else {
      mark(index, state, event.summary_text);
    }
    current = index;
  }

  const marker = Object.hasOwn(statusStages, run.status) ? statusStages[run.status] : undefined;
  if (marker) {
    mark(...marker, undefined, run.status);
    current = marker[0];
  }
  if (getPrHref(run.prUrl)) {
    mark(6, "passed");
    if (!marker) current = 6;
  }
  return { steps, current, status: getRunStatusMeta(run.status).label };
}

function getPrHref(url?: string | null) {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

function ClaimSummary({ status, prUrl, prNumber, className }: Summary) {
  const href = getPrHref(prUrl);
  const { label, variant } = getRunStatusMeta(status);
  return (
    <div className={cn("flex flex-wrap items-center gap-3", className)}>
      <span data-slot="badge" className={cn(badgeVariants({ variant }), "font-mono")}>
        {label}
      </span>
      {href ? (
        <a href={href} className="rounded-sm text-ui text-primary underline underline-offset-2">
          {prNumber ? `Pull request #${prNumber}` : "Open pull request"}
        </a>
      ) : <p className="text-ui text-text-muted">No pull request yet.</p>}
    </div>
  );
}

/** Shares the seven-stage inspector and a static status-only claim summary. */
export function RunTrack(props: RunTrackProps) {
  if (props.mode === "summary") return <ClaimSummary {...props} />;
  if (props.mode === "simulation") return <SimulationInspector labels={runSteps} className={props.className} />;
  return (
    <MemberInspector
      key={props.run.id}
      {...adaptMemberRun(props)}
      labels={runSteps}
      className={props.className}
    />
  );
}
