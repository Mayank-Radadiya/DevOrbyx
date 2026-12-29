import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getRunStatusMeta } from "@/lib/runs/status-meta";
import { useRunEvents } from "@/lib/hooks/use-run-events";
import type { RunDetail, RunReviewViewProps } from "./run-review-types";

type RunReviewStateOptions = Pick<
  RunReviewViewProps,
  "orgId" | "repoId" | "runId" | "initialRun" | "initialEvents"
>;

type DetailState = {
  run: RunDetail;
  reconciledStatusEventId: string | null;
  refreshState: "idle" | "pending" | "error";
};

/** Keeps the authorized plan and the event it was loaded for in sync. */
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
  const [{ run, reconciledStatusEventId, refreshState }, setDetails] = useState<DetailState>({
    run: initialRun,
    reconciledStatusEventId: null,
    refreshState: "idle",
  });
  const [initialUpdatedAt] = useState(() => {
    // Older callers provide only the server-rendered event history as a baseline.
    const cutoff = initialRun.updatedAt ?? initialEvents?.at(-1)?.timestamp;
    return cutoff ? Date.parse(cutoff) : -Infinity;
  });
  const currentEventId = useRef<string | null>(null);
  const activeRequest = useRef<AbortController | null>(null);

  const latestStatusEvent = events.findLast(
    (event) =>
      event.run_id === runId &&
      event.event_type === "status_changed" &&
      Date.parse(event.timestamp) > initialUpdatedAt
  );
  const latestStatusEventId = latestStatusEvent?.id ?? null;
  const [liveStatus, ...reasonParts] = latestStatusEvent?.summary_text.split(" — ") ?? [];
  const label = liveStatus && getRunStatusMeta(liveStatus).label;
  const reportedRun =
    latestStatusEventId !== reconciledStatusEventId && label && label !== "Unknown"
      ? {
          ...run,
          status: liveStatus,
          rejectionReason: reasonParts.length ? reasonParts.join(" — ") : run.rejectionReason,
        }
      : run;

  useLayoutEffect(() => {
    currentEventId.current = latestStatusEventId;
    // Invalidate the old request at commit, before the passive refresh effect runs.
    return () => activeRequest.current?.abort();
  }, [latestStatusEventId, orgId, repoId, runId]);

  const refresh = useCallback(async () => {
    activeRequest.current?.abort();
    const request = new AbortController();
    activeRequest.current = request;
    const eventId = currentEventId.current;
    setDetails((current) => ({ ...current, refreshState: "pending" }));

    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs/${runId}`, {
        cache: "no-store",
        signal: request.signal,
      });
      if (!res.ok) throw new Error("Run details could not be loaded");
      const data = (await res.json()) as { run: RunDetail };
      if (request.signal.aborted) return;
      setDetails({ run: data.run, reconciledStatusEventId: eventId, refreshState: "idle" });
    } catch {
      if (!request.signal.aborted) {
        setDetails((current) => ({ ...current, refreshState: "error" }));
      }
      return;
    }
    router.refresh();
  }, [orgId, repoId, runId, router]);

  useEffect(() => {
    if (latestStatusEventId !== null) void refresh();
  }, [refresh, latestStatusEventId]);

  return {
    run,
    reportedRun,
    latestStatusEventId,
    reconciledStatusEventId,
    refreshState,
    refresh,
    events,
    connected,
    loading,
  };
}
