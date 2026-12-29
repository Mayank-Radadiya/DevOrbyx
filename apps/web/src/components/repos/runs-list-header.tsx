import { PageHeader } from "@/components/redesign/page-header";
import { QuickStartRun } from "@/components/runs/quick-start-run";
import { StartRunWizard } from "@/components/runs/start-run-wizard";
import { Badge } from "@/components/ui/badge";

/** Labels repository run history and offers both existing dispatch flows. */
export function RunsListHeader({
  org,
  repo,
  canStart,
}: {
  org: { id: string; slug: string };
  repo: { id: string; fullName: string; isActive: boolean };
  canStart: boolean;
}) {
  return (
    <>
      <PageHeader
        title="Agent Runs"
        description={
          <span className="flex flex-wrap items-center gap-2 wrap-anywhere">
            {repo.fullName}
            {!repo.isActive && <Badge variant="destructive">Inactive</Badge>}
          </span>
        }
      />
      {canStart && (
        <div className="flex flex-wrap gap-2 sm:justify-end">
          <StartRunWizard orgId={org.id} slug={org.slug} repoId={repo.id} />
          <QuickStartRun
            orgId={org.id}
            repoId={repo.id}
            basePath={`/dashboard/${org.slug}/repos/${repo.id}/runs`}
          />
        </div>
      )}
    </>
  );
}
