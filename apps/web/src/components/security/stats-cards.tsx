import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { SecurityOverviewStats } from "@/lib/security";

interface SecurityStatsCardsProps {
  stats: SecurityOverviewStats;
}

/** Leads with policy posture and ranks the repositories with the most findings. */
export function SecurityStatsCards({ stats }: SecurityStatsCardsProps) {
  const { totalLast30Days, criticalViolations, topNoisyRepos } = stats;

  return (
    <Card variant="outline">
      <div className="grid min-w-0 gap-px overflow-hidden rounded-[inherit] bg-hairline lg:grid-cols-[1fr_1fr_1.5fr]">
        <dl className="min-w-0 space-y-2 bg-panel p-4 sm:px-5" data-testid="stats-card-total">
          <dt className="text-caption font-medium text-text-muted">Total Violations (Last 30 Days)</dt>
          <dd className="text-title font-medium tracking-tight text-text tabular-nums" data-testid="stats-total-violations">
            {totalLast30Days.toLocaleString("en-US")}
          </dd>
          <dd className="text-caption text-text-muted">
            {totalLast30Days === 0
              ? "All active policies passed without violation"
              : "Detected across PR reviews and automated scans"}
          </dd>
        </dl>

        <dl className="min-w-0 space-y-2 bg-panel p-4 sm:px-5" data-testid="stats-card-critical">
          <dt className="text-caption font-medium text-text-muted">Critical Violations</dt>
          <dd className="flex flex-wrap items-baseline gap-2">
            <span className="text-title font-medium tracking-tight text-text tabular-nums" data-testid="stats-critical-violations">
              {criticalViolations.toLocaleString("en-US")}
            </span>
            <Badge variant={criticalViolations > 0 ? "error" : "success"}>
              {criticalViolations > 0 ? "Action Required" : "Clean"}
            </Badge>
          </dd>
          <dd className="text-caption text-text-muted">
            {criticalViolations === 0
              ? "No blocking security violations detected"
              : "Strict policies triggering review blockers"}
          </dd>
        </dl>

        <section className="min-w-0 space-y-2 bg-panel p-4 sm:px-5" data-testid="stats-card-noisiest">
          <h2 className="text-caption font-medium text-text-muted">Top 3 Noisiest Repositories</h2>
          <div data-testid="stats-noisiest-repos">
            {topNoisyRepos.length > 0 ? (
              <ol className="divide-y divide-hairline">
                {topNoisyRepos.map((repo) => (
                  <li key={repo.repoId ?? repo.repoName} className="flex min-w-0 items-center justify-between gap-3 py-1.5 text-caption">
                    <span className="min-w-0 truncate font-medium text-text" title={repo.repoName}>
                      {repo.repoName}
                    </span>
                    <span className="shrink-0 tabular-nums text-text-muted">
                      {repo.count.toLocaleString("en-US")} {repo.count === 1 ? "violation" : "violations"}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-caption text-text-muted">No repository violations recorded</p>
            )}
          </div>
        </section>
      </div>
    </Card>
  );
}
