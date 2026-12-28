import { ContextSnapshots, type SnapshotView } from "@/components/runs/context-snapshots";
import { RunEventFeed } from "@/components/runs/run-event-feed";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { RunEvent } from "@/lib/hooks/use-run-events";
import styles from "./run-review-activity.module.css";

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
  return (
    <Tabs defaultValue="activity" className="min-w-0">
      <TabsList aria-label="Run detail views" className="w-full border-border">
        <TabsTrigger value="activity">Live Activity</TabsTrigger>
        <TabsTrigger value="snapshots">Context Snapshots</TabsTrigger>
      </TabsList>
      <TabsContent value="activity" className={styles.activity}>
        <span className="sr-only" role="status">
          {connected ? "Receiving live updates." : "Live updates inactive."}
        </span>
        <RunEventFeed
          events={events}
          connected={connected}
          loading={loading}
          className="max-h-96"
        />
      </TabsContent>
      <TabsContent value="snapshots" className={styles.snapshots}>
        <ContextSnapshots snapshots={snapshots} repoFullName={repoFullName} />
      </TabsContent>
    </Tabs>
  );
}
