"use client";

import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Switch } from "@/components/ui/switch";

interface FeatureToggleSwitchProps {
  ariaLabel: string;
  checked: boolean;
  toggleAction?: (nextValue: boolean) => Promise<{ ok: boolean }>;
}

/** Toggles one flag and announces whether the update was saved. */
export function FeatureToggleSwitch({
  ariaLabel,
  checked,
  toggleAction,
}: FeatureToggleSwitchProps) {
  const [optimistic, setOptimistic] = useState(checked);
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<"saved" | "failed" | null>(null);

  return (
    <div className="flex flex-col items-end">
      <Switch
        checked={optimistic}
        disabled={isPending || !toggleAction}
        aria-label={ariaLabel}
        className="motion-reduce:[&_[data-slot=switch-thumb]]:transition-none"
        onCheckedChange={(next) => {
          if (!toggleAction) return;
          setResult(null);
          setOptimistic(next);
          startTransition(async () => {
            const response = await toggleAction(next);
            if (!response.ok) {
              setOptimistic(checked);
            }
            setResult(response.ok ? "saved" : "failed");
          });
        }}
      />
      <span role="status" className="mt-2 text-xs text-muted-foreground empty:mt-0">
        {isPending ? "Saving…" : result === "saved" ? "Saved" : null}
      </span>
      {result === "failed" && (
        <Alert variant="destructive" className="mt-2 whitespace-normal p-2 text-xs">
          Couldn’t save. Try again.
        </Alert>
      )}
    </div>
  );
}
