"use client";

import { Ellipsis } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";

interface FindingAction<Status extends string> {
  value: Status;
  label: string;
  testId?: string;
}

/** Displays the allowed dispositions for a security finding. */
export function FindingActions<Status extends string>({
  label,
  status,
  actions,
  onChange,
  pending,
}: {
  label: string;
  status: Status;
  actions: readonly FindingAction<Status>[];
  onChange: (status: Status) => void;
  pending?: boolean;
}) {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-[var(--target)]"
            aria-label={label}
            disabled={pending}
          >
            <Ellipsis aria-hidden="true" className="size-4" />
          </Button>
        }
      />
      <PopoverContent align="end" className="w-44 p-1 motion-reduce:transition-none">
        <PopoverTitle className="sr-only">{label}</PopoverTitle>
        {actions.map(({ value, label: actionLabel, testId }) => (
          <PopoverClose
            key={value}
            render={
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full min-h-[var(--target)] justify-start"
                disabled={status === value}
                data-testid={testId}
                onClick={() => onChange(value)}
              >
                {actionLabel}
              </Button>
            }
          />
        ))}
      </PopoverContent>
    </Popover>
  );
}
