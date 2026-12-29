"use client";

import { useMemo, useState } from "react";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { ProvenancePopoverContent } from "./provenance-popover";

/**
 * Task 188 — Read-only code viewer with clickable line annotations.
 * Each line number opens a popover that lazily fetches provenance for
 * that exact line (no fetch until the user clicks).
 */
export function InteractiveViewer({
  repoId,
  file,
  code,
}: {
  repoId: string;
  file: string;
  code: string;
}): React.ReactElement {
  const lines = useMemo(() => code.split("\n"), [code]);

  if (!code) {
    return (
      <p data-testid="code-viewer-empty" className="wrap-anywhere text-ui text-text-muted">
        No content to display for {file}.
      </p>
    );
  }

  return (
    <div data-testid="code-viewer" className="min-w-0 rounded-xl border border-hairline bg-panel">
      <div className="rounded-t-xl border-b border-hairline bg-surface px-4 py-2 font-mono text-caption wrap-anywhere text-text-muted">
        {file}
      </div>
      <div
        role="region"
        aria-label="File contents"
        tabIndex={0}
        className="max-w-full overflow-x-auto rounded-b-xl py-2 font-mono text-caption leading-6 focus-visible:inset-ring-2 focus-visible:inset-ring-ring"
      >
        {lines.map((text, i) => (
          <CodeLine key={i} repoId={repoId} file={file} lineNumber={i + 1} text={text} />
        ))}
      </div>
    </div>
  );
}

function CodeLine({
  repoId,
  file,
  lineNumber,
  text,
}: {
  repoId: string;
  file: string;
  lineNumber: number;
  text: string;
}): React.ReactElement {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="flex w-max min-w-full hover:bg-surface-hover">
        <PopoverTrigger
          aria-label={`Show provenance for line ${lineNumber}`}
          data-testid={`code-line-${lineNumber}`}
          className={cn(
            "min-h-[var(--target)] w-14 shrink-0 cursor-pointer px-3 text-right text-muted-foreground tabular-nums outline-none select-none",
            "hover:text-foreground hover:underline focus-visible:inset-ring-2 focus-visible:inset-ring-ring",
            open && "text-primary"
          )}
        >
          {lineNumber}
        </PopoverTrigger>
        <code className="flex-1 self-center pr-4 whitespace-pre">{text || " "}</code>
      </div>
      <PopoverContent
        side="right"
        align="start"
        className="max-h-[var(--available-height)] w-96 max-w-[min(90vw,var(--available-width))] overflow-y-auto rounded-[var(--radius-dialog)] motion-reduce:transition-none"
      >
        <PopoverTitle className="sr-only">Provenance for line {lineNumber}</PopoverTitle>
        {open ? <ProvenancePopoverContent repoId={repoId} file={file} line={lineNumber} /> : null}
      </PopoverContent>
    </Popover>
  );
}
