import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { getInstallationPipeline } from "./repo-connect-installation";

const PIPELINE_LABELS = ["Grant GitHub access", "Activate repositories", "Auto-index & triage"];

/** Displays connection, activation and indexing progress. */
export function RepoConnectPipeline({
  isConnected,
  activeCount,
  readyCount,
  indexingCount,
}: {
  isConnected: boolean;
  activeCount: number;
  readyCount: number;
  indexingCount: number;
}) {
  const steps = getInstallationPipeline(isConnected, { activeCount, readyCount, indexingCount });

  return (
    <ol
      aria-label="Repository setup progress"
      className="grid gap-4 rounded-lg border border-hairline bg-surface p-3 @xl:grid-cols-3"
    >
      {steps.map(({ state, sublabel }, index) => (
        <li
          key={PIPELINE_LABELS[index]}
          className="flex min-w-0 items-start gap-2"
          aria-current={state === "active" ? "step" : undefined}
        >
          <span
            aria-hidden="true"
            className={cn(
              "flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums",
              state === "done" && "border-transparent bg-tint-success text-success",
              state === "active" && "border-primary bg-tint-accent text-primary",
              state === "pending" && "border-input text-muted-foreground"
            )}
          >
            {state === "done" ? <Check className="size-4" /> : index + 1}
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <span
              className={cn(
                "text-sm font-medium wrap-anywhere",
                state === "pending" && "text-muted-foreground"
              )}
            >
              {PIPELINE_LABELS[index]}
            </span>
            {sublabel && (
              <span
                className={cn(
                  "text-caption tabular-nums",
                  state === "done" ? "text-success" : "text-muted-foreground"
                )}
              >
                {sublabel}
              </span>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
