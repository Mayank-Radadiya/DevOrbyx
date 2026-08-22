"use client";

import { useState, useTransition } from "react";
import { Switch } from "@/components/ui/switch";

interface FeatureToggleSwitchProps {
  checked: boolean;
  onToggle: (nextValue: boolean) => Promise<{ ok: boolean }>;
}

export function FeatureToggleSwitch({ checked, onToggle }: FeatureToggleSwitchProps) {
  const [optimistic, setOptimistic] = useState(checked);
  const [isPending, startTransition] = useTransition();

  return (
    <Switch
      checked={optimistic}
      disabled={isPending}
      aria-label="Toggle feature flag"
      onCheckedChange={(next) => {
        setOptimistic(next);
        startTransition(async () => {
          const result = await onToggle(next);
          if (!result.ok) {
            setOptimistic(checked);
          }
        });
      }}
    />
  );
}
