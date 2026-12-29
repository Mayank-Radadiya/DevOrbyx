import { DiffEvidence, type DiffEvidenceProps } from "@/components/redesign/diff-evidence";
import { RunTrack, type StepEvidence } from "@/components/redesign/run-track";
import type { RunEvent } from "@/lib/hooks/use-run-events";
import { getRunStatusMeta } from "@/lib/runs/status-meta";
import type { RunDetail, RunReviewViewProps } from "./run-review-types";

/** Uses newer recorded status events for display while leaving decisions on the existing action state. */
export function getReportedRun(run: RunDetail, events: readonly RunEvent[]): RunDetail {
  if (!run.updatedAt) return run;
  const updated = Date.parse(run.updatedAt);
  const latest = events.findLast(
    (event) =>
      event.run_id === run.id &&
      event.event_type === "status_changed" &&
      Date.parse(event.timestamp) > updated
  );
  if (!latest) return run;
  const [status, reason] = latest.summary_text.split(" — ", 2);
  if (getRunStatusMeta(status).label === "Unknown") return run;
  return { ...run, status, rejectionReason: reason ?? run.rejectionReason };
}

type EvidenceProps = {
  run: RunDetail;
  events: RunEvent[];
} & Pick<RunReviewViewProps, "snapshots" | "metadata" | "diffs">;

function getGateOutcome(run: RunDetail, events: RunEvent[]) {
  const gate = events.findLast(
    ({ run_id, event_type }) =>
      run_id === run.id && (event_type === "gate_b_passed" || event_type === "gate_b_rejected")
  );
  if (run.status === "paused_rogue_agent_rollback" || gate?.event_type === "gate_b_rejected") {
    return {
      label: "Blocked at Gate 2",
      reason: gate?.event_type === "gate_b_rejected" ? gate.summary_text : run.rejectionReason,
      blocked: true,
    };
  }
  if (gate?.event_type === "gate_b_passed") {
    return { label: "Gate 2 passed", reason: gate.summary_text, blocked: false };
  }
  return null;
}

/** Connects the shared member inspector to authorized run records. */
export function RunReviewTrack({ run, events, snapshots, diffs }: EvidenceProps) {
  const outcome = getGateOutcome(run, events);
  const draft: StepEvidence | undefined = run.plan?.summary
    ? {
        title: "Recorded work plan",
        description: `Plan summary: ${run.plan.summary}`,
      }
    : undefined;
  return (
    <section className="min-w-0 rounded-xl border border-hairline bg-panel p-3 sm:p-4">
      <h2 className="mb-2 text-section font-medium tracking-tight">Run Track</h2>
      <RunTrack
        mode="member"
        run={run}
        events={events}
        snapshots={snapshots}
        evidence={{
          "Draft Plan": draft,
          "Gate 2 Outcome": outcome
            ? {
                title: outcome.blocked ? "Outcome blocked" : "Outcome passed",
                description: outcome.reason ?? undefined,
                diff: diffs?.find(({ type }) => type === "Observed drift"),
              }
            : undefined,
        }}
        className="rounded-none border-0 bg-transparent p-0 shadow-none"
      />
    </section>
  );
}

/** Separates plan scope from the latest recorded Gate 2 outcome and observed paths. */
export function RunReviewScope({ run, events, metadata, diffs }: EvidenceProps) {
  const outcome = getGateOutcome(run, events);
  const paths = [
    ...new Set(
      run.plan?.steps?.flatMap((step) => (Array.isArray(step.files) ? step.files : [])) ?? []
    ),
  ];
  const approved = metadata?.approvedByUserId;
  const violations = Array.isArray(run.plan?.gateBViolations) ? run.plan.gateBViolations : [];
  const observed = [
    ...new Set([
      ...violations.flatMap((violation) =>
        typeof violation?.file_path === "string" ? [violation.file_path] : []
      ),
      ...(diffs?.filter(({ type }) => type === "Observed drift").map(({ filename }) => filename) ??
        []),
    ]),
  ];

  return (
    <section
      aria-label="Scope check"
      className="grid min-w-0 gap-3 rounded-xl border border-hairline bg-panel p-4"
    >
      <h2 className="text-section font-medium tracking-tight">Scope check</h2>
      <dl className="grid gap-2 text-caption wrap-anywhere">
        <div className="rounded-md bg-surface p-2">
          <dt className="mb-1 text-text-muted">{approved ? "Approved paths" : "Proposed paths"}</dt>
          <dd>
            {paths.length ? (
              <ul>
                {paths.map((path) => (
                  <li key={path}>
                    <code translate="no">{path}</code>
                  </li>
                ))}
              </ul>
            ) : (
              "No paths recorded."
            )}
          </dd>
        </div>
        <div
          className={
            outcome?.blocked
              ? "rounded-md bg-tint-danger p-2 text-danger"
              : "rounded-md bg-surface p-2"
          }
        >
          <dt className="mb-1 text-text-muted">Observed outcome</dt>
          <dd className="font-medium">{outcome?.label ?? "No Gate 2 verdict recorded"}</dd>
          {outcome?.reason && <dd className="mt-1">{outcome.reason}</dd>}
          {observed.length > 0 && (
            <dd className="mt-1">
              <ul>
                {observed.map((path) => (
                  <li key={path}>
                    <code translate="no">{path}</code>
                  </li>
                ))}
              </ul>
            </dd>
          )}
        </div>
      </dl>
      {approved && (
        <p className="text-caption text-text-muted">
          Approved by <code title={approved}>{approved.slice(0, 8)}</code>
        </p>
      )}
    </section>
  );
}

/** Renders source hunks only when supplied by the authorized evidence source. */
export function RunReviewDiff({
  diffs,
  prUrl,
}: {
  diffs: readonly DiffEvidenceProps[];
  prUrl?: string | null;
}) {
  return (
    <section
      aria-label="Diff evidence"
      className="grid min-w-0 gap-3 rounded-xl border border-hairline bg-panel p-4"
    >
      <h2 className="text-section font-medium tracking-tight">Diff evidence</h2>
      {diffs.length > 0 ? (
        diffs.map((diff, index) => <DiffEvidence key={`${diff.filename}-${index}`} {...diff} />)
      ) : (
        <div className="rounded-md bg-evidence-surface px-3 py-4 text-caption text-text-muted">
          <p>No source diff is available in the recorded evidence.</p>
          {prUrl && (
            <a
              href={prUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-(--target) items-center rounded-sm text-primary underline underline-offset-2"
            >
              View changes in the pull request
            </a>
          )}
        </div>
      )}
    </section>
  );
}
