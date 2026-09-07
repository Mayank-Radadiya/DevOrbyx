import { Bot, CheckCircle2, GitPullRequest, Play } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import type { ContributorStats } from "@/lib/users/stats";

const CARDS = [
  {
    key: "issuesSolved",
    label: "Issues solved",
    testId: "stats-issues-solved",
    Icon: CheckCircle2,
  },
  {
    key: "totalPrsMerged",
    label: "PRs merged",
    testId: "stats-prs-merged",
    Icon: GitPullRequest,
  },
  {
    key: "aiAssistedPrsMerged",
    label: "AI-assisted PRs merged",
    testId: "stats-ai-prs-merged",
    Icon: Bot,
  },
  {
    key: "runsTriggered",
    label: "Runs triggered",
    testId: "stats-runs-triggered",
    Icon: Play,
  },
] as const;

/** Factual metrics grid — raw counts only, no scores or badges. */
export function StatsGrid({ stats }: { stats: ContributorStats }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="stats-grid">
      {CARDS.map(({ key, label, testId, Icon }) => (
        <Card key={key} className="border-border/80 bg-card shadow-xs">
          <CardContent className="flex flex-col gap-1.5 p-4">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Icon className="size-3.5" aria-hidden />
              <span>{label}</span>
            </span>
            <span
              data-testid={testId}
              className="text-2xl font-bold tabular-nums tracking-tight text-foreground"
            >
              {stats[key]}
            </span>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
