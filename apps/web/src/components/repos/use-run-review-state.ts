import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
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

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs/${runId}`, {
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as { run: RunDetail };
      setRun(data.run);
      router.refresh();
    }
  }, [orgId, repoId, runId, router]);

  return { run, refresh, events, connected, loading };
}
