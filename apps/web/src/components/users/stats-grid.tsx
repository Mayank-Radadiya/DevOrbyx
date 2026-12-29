import type { ContributorStats } from "@/lib/users/stats";

const metrics = [
  { key: "issuesSolved", label: "Issues solved", testId: "stats-issues-solved" },
  { key: "totalPrsMerged", label: "PRs merged", testId: "stats-prs-merged" },
  { key: "aiAssistedPrsMerged", label: "AI-assisted PRs merged", testId: "stats-ai-prs-merged" },
  { key: "runsTriggered", label: "Runs triggered", testId: "stats-runs-triggered" },
] as const;

/** Presents the four recorded contribution counts in one summary. */
export function StatsGrid({ stats }: { stats: ContributorStats }) {
  return (
    <dl
      className="grid grid-cols-2 gap-px overflow-clip rounded-xl border border-hairline bg-hairline md:grid-cols-4"
      data-testid="stats-grid"
    >
      {metrics.map(({ key, label, testId }) => (
        <div key={key} className="flex min-w-0 flex-col gap-1 bg-panel p-4 sm:p-6">
          <dt className="text-caption text-text-muted">{label}</dt>
          <dd data-testid={testId} className="text-title font-medium tracking-tight tabular-nums wrap-anywhere">
            {stats[key]}
          </dd>
        </div>
      ))}
    </dl>
  );
}
