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
    <div className="mt-6 pt-5 border-t border-zinc-200/60 dark:border-white/6">
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {steps.map(({ state, sublabel }, index) => (
          <PipelineStep
            key={PIPELINE_LABELS[index]}
            number={index + 1}
            label={PIPELINE_LABELS[index]}
            sublabel={sublabel}
            state={state}
            isLast={index === steps.length - 1}
          />
        ))}
      </div>
    </div>
  );
}

interface PipelineStepProps {
  number: number;
  label: string;
  sublabel?: string;
  state: "done" | "active" | "pending";
  isLast?: boolean;
}

function PipelineStep({ number, label, sublabel, state, isLast }: PipelineStepProps) {
  return (
    <div className="flex items-center gap-0 flex-1 sm:flex-none">
      {/* Node */}
      <div className="flex items-center shrink-0">
        <div
          className={cn(
            "flex size-7 items-center justify-center rounded-full border text-xs font-semibold font-mono transition-all duration-300 shrink-0",
            state === "done" &&
              "border-emerald-500/80 bg-emerald-500 text-white shadow-[0_0_12px_rgba(16,185,129,0.35)]",
            state === "active" &&
              "border-blue-500 bg-blue-500 text-white shadow-[0_0_12px_rgba(59,130,246,0.35)] ring-2 ring-blue-500/20",
            state === "pending" &&
              "border-zinc-200 bg-zinc-100/80 text-zinc-400 dark:border-white/10 dark:bg-white/4 dark:text-zinc-500"
          )}
        >
          {state === "done" ? <Check className="size-3.5 stroke-[2.5]" /> : number}
        </div>

        {/* Label */}
        <div className="ml-2.5 flex flex-col min-w-0">
          <span
            className={cn(
              "text-xs font-medium leading-none whitespace-nowrap",
              state === "done" && "text-zinc-900 dark:text-zinc-100",
              state === "active" && "text-zinc-900 font-semibold dark:text-zinc-100",
              state === "pending" && "text-zinc-500 dark:text-zinc-400"
            )}
          >
            {label}
          </span>
          {sublabel && (
            <span
              className={cn(
                "mt-0.5 text-[10px] font-mono whitespace-nowrap",
                state === "done" && "text-emerald-600 dark:text-emerald-400",
                state === "active" && "text-blue-600 dark:text-blue-400 font-medium",
                state === "pending" && "text-zinc-400 dark:text-zinc-500"
              )}
            >
              {sublabel}
            </span>
          )}
        </div>
      </div>

      {/* Connector line */}
      {!isLast && (
        <div
          className={cn(
            "mx-3 h-px flex-1 min-w-4 sm:min-w-8 transition-colors duration-300",
            state === "done"
              ? "bg-linear-to-r from-emerald-500/50 to-emerald-500/20"
              : "bg-zinc-200 dark:bg-white/8"
          )}
          aria-hidden="true"
        />
      )}
    </div>
  );
}
