import { Suspense } from "react";
import { PageHeader } from "@/components/redesign/page-header";
import { ActivityFeed, type ActivityRepoOption } from "./activity-feed";
import { ActivitySkeleton } from "./activity-skeleton";

/** Frames the ledger and reserves room for the feed while its filters load. */
export function ActivityView({
  organization,
  orgId,
  orgSlug,
  repos,
}: {
  organization: string;
  orgId: string;
  orgSlug: string;
  repos: ActivityRepoOption[];
}) {
  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div className="min-w-0 space-y-2">
        <p className="min-w-0 truncate text-caption text-text-muted" title={organization}>{organization}</p>
        <PageHeader
          title="AI activity feed"
          description="Browse pull request reviews and issue triage recorded by the Project Brain."
        />
      </div>
      <Suspense fallback={<ActivitySkeleton />}>
        <ActivityFeed orgId={orgId} orgSlug={orgSlug} repos={repos} />
      </Suspense>
    </div>
  );
}
