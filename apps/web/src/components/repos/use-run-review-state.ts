import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getRunStatusMeta } from "@/lib/runs/status-meta";
import { useRunEvents } from "@/lib/hooks/use-run-events";
import type { RunDetail, RunReviewViewProps } from "./run-review-types";

type RunReviewStateOptions = Pick<
  RunReviewViewProps,
  "orgId" | "repoId" | "runId" | "initialRun" | "initialEvents"
>;

/** Keeps detail and event state for the org-member view selected by the server. */
export function useRunReviewState({
  orgId,
  repoId,
  runId,
  initialRun,
  initialEvents,
}: RunReviewStateOptions) {
  const { events, connected, loading } = useRunEvents(
    orgId,
    repoId,
    runId,
    initialRun.status,
    initialEvents
  );
  const router = useRouter();
  const [run, setRun] = useState<RunDetail>(initialRun);
  const lastRefreshEvent = useRef<string | null>(null);

  // Older callers only have the server-rendered event history as a freshness boundary.
  const cutoff = run.updatedAt ?? initialEvents?.at(-1)?.timestamp;
  const updated = cutoff ? Date.parse(cutoff) : -Infinity;
  const latestStatusEvent = events.findLast(
    (event) =>
      event.run_id === runId &&
      event.event_type === "status_changed" &&
      Date.parse(event.timestamp) > updated
  );
  const [liveStatus, ...reasonParts] = latestStatusEvent?.summary_text.split(" — ") ?? [];
  const label = liveStatus && getRunStatusMeta(liveStatus).label;
  const liveStatusKnown = label && label !== "Unknown";
  const refreshEventId = liveStatusKnown ? latestStatusEvent?.id : undefined;
  const reportedRun = liveStatusKnown
    ? {
        ...run,
        status: liveStatus,
        rejectionReason: reasonParts.length ? reasonParts.join(" — ") : run.rejectionReason,
      }
    : run;

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs/${runId}`, {
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as { run: RunDetail };
      setRun((current) =>
        current.updatedAt &&
        data.run.updatedAt &&
        Date.parse(current.updatedAt) > Date.parse(data.run.updatedAt)
          ? current
          : data.run
      );
      router.refresh();
    }
  }, [orgId, repoId, runId, router]);

  useEffect(() => {
    if (!refreshEventId || lastRefreshEvent.current === refreshEventId) return;
    lastRefreshEvent.current = refreshEventId;
    // Keep the live status visible if the best-effort refresh fails.
    void refresh().catch(() => {});
  }, [refresh, refreshEventId]);

  return { run, reportedRun, refresh, events, connected, loading };
}
