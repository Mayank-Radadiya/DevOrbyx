"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";

interface SegmentedControlProps<Value extends string> {
  label: string;
  options: readonly { value: Value; label: string; disabled?: boolean }[];
  value: Value;
  onValueChange: (value: Value) => void;
  className?: string;
}

/** Groups exclusive choices on one track using native radio navigation. */
export function SegmentedControl<Value extends string>({
  label, options, value, onValueChange, className,
}: SegmentedControlProps<Value>) {
  const name = useId();

  return (
    <fieldset className={cn("min-w-0", className)}>
      <legend className="sr-only">{label}</legend>
      <div className="flex gap-1 rounded-lg bg-segmented-track p-1">
        {options.map((option) => (
          <label key={option.value} className="relative min-w-0 flex-1">
            <input
              type="radio"
              className="peer sr-only"
              name={name}
              value={option.value}
              checked={value === option.value}
              disabled={option.disabled}
              onChange={() => onValueChange(option.value)}
            />
            <span className="flex min-h-(--target) cursor-pointer items-center justify-center rounded-md border border-transparent px-1 pb-1 text-center text-meta font-medium wrap-anywhere sm:px-2 sm:text-caption text-text-muted hover:text-text after:absolute after:inset-x-1/4 after:bottom-1 after:hidden after:h-0.5 after:rounded-full after:bg-primary peer-checked:border-border peer-checked:bg-surface-raised peer-checked:text-text peer-checked:after:block peer-checked:shadow-[var(--shadow-card)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring peer-disabled:cursor-not-allowed peer-disabled:opacity-60 forced-colors:peer-checked:border-[Highlight] forced-colors:peer-checked:after:bg-[Highlight]">
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
