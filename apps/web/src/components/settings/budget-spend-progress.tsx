import { Progress, ProgressIndicator, ProgressTrack } from "@/components/ui/progress";

/** Displays the capped meter while announcing the actual spend and limit in USD. */
export function BudgetSpendProgress({
  label,
  spent,
  cap,
  percent,
}: {
  label: string;
  spent: number;
  cap: number;
  percent: number;
}) {
  const value = Number.isFinite(percent) ? Math.max(0, percent) : 0;
  return (
    <Progress value={value} aria-label={label} aria-valuetext={`${spent} USD spent of ${cap} USD`}>
      <ProgressTrack className="h-2 border border-input bg-background">
        <ProgressIndicator
          className={percent >= 80 ? "bg-destructive" : "bg-success"}
          style={{ width: `${Math.max(value, 1)}%` }}
        />
      </ProgressTrack>
    </Progress>
  );
}
