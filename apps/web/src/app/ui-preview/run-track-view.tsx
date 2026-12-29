import { RunTrack } from "@/components/redesign/run-track";
import { PageHeader } from "@/components/redesign/page-header";
import { previewClock } from "@/lib/ui-preview/preview-url";
import { PreviewSimulation } from "./preview-simulation";

const runId = "synthetic-run";
const memberEvents = [
  { event_type: "plan_generated", summary_text: "Adjust retry limits", timestamp: previewClock },
  { event_type: "gate_a_passed", summary_text: "The proposed change is in scope", timestamp: "2026-06-15T12:00:01.000Z" },
  { event_type: "status_changed", summary_text: "approved", timestamp: "2026-06-15T12:00:02.000Z" },
  { event_type: "agent_loop_completed", summary_text: "Sandbox work finished", timestamp: "2026-06-15T12:00:03.000Z" },
  { event_type: "gate_b_rejected", summary_text: "A protected file was changed", timestamp: "2026-06-15T12:00:04.000Z" },
].map((event) => ({ ...event, run_id: runId }));

/** Shows simulation, member evidence and the initiator-only summary. */
export default function RunTrackView({ state }: { state: string }) {
  return (
    <div className="mx-auto grid max-w-3xl gap-4 px-4 py-6 sm:px-6 xl:px-8">
      <PageHeader title="Run Track" />
      {state === "redacted-summary" ? (
        <RunTrack mode="summary" status="paused_rogue_agent_rollback" />
      ) : state === "gate-2-blocked" ? (
        <RunTrack
          mode="member"
          run={{ id: runId, status: "paused_rogue_agent_rollback" }}
          events={memberEvents}
          evidence={{
            "Gate 2 Outcome": {
              title: "Observed changes exceed approved scope",
              description: "The agent changed protected code. Gate 2 blocked the pull request.",
              diff: {
                filename: "src/auth/session.ts",
                type: "Observed drift",
                lines: [
                  { kind: "delete", text: "const ttlMinutes = 30", oldNumber: 64 },
                  { kind: "add", text: "const ttlMinutes = 90", newNumber: 64 },
                ],
              },
            },
          }}
        />
      ) : (
        <PreviewSimulation state={state}>
          <RunTrack mode="simulation" />
        </PreviewSimulation>
      )}
    </div>
  );
}
