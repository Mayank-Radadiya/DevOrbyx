import { useState } from "react";
import { ContextSnapshots, type SnapshotView } from "@/components/runs/context-snapshots";
import { RunEventFeed } from "@/components/runs/run-event-feed";
import type { RunEvent } from "@/lib/hooks/use-run-events";

/** Switches between activity and snapshots while the parent keeps the event stream alive. */
export function RunReviewActivity({
  events,
  connected,
  loading,
  snapshots,
  repoFullName,
}: {
  events: RunEvent[];
  connected: boolean;
  loading: boolean;
  snapshots: SnapshotView[];
  repoFullName: string;
}) {
  const [detailTab, setDetailTab] = useState<"activity" | "snapshots">("activity");
  return (
    <>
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
    </>
  );
}
