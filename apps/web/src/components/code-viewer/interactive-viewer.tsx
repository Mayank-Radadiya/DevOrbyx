"use client";

import { useMemo, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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
      <p data-testid="code-viewer-empty" className="text-sm text-muted-foreground">
        No content to display for {file}.
      </p>
    );
  }

  return (
    <div
      data-testid="code-viewer"
      className="overflow-hidden rounded-xl border border-border/60 bg-card"
    >
      <div className="border-b border-border/60 bg-muted/50 px-4 py-2 font-mono text-xs text-muted-foreground">
        {file}
      </div>
      <div className="overflow-x-auto py-2 font-mono text-xs leading-6">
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
      <div className="flex hover:bg-accent/50">
        <PopoverTrigger
          aria-label={`Show provenance for line ${lineNumber}`}
          data-testid={`code-line-${lineNumber}`}
          className={cn(
            "w-14 shrink-0 cursor-pointer px-3 text-right text-muted-foreground tabular-nums outline-none select-none",
            "hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-primary",
            open && "text-primary"
          )}
        >
          {lineNumber}
        </PopoverTrigger>
        <code className="flex-1 pr-4 whitespace-pre">{text || " "}</code>
      </div>
      <PopoverContent side="right" align="start" className="w-96 max-w-[90vw]">
        {open ? <ProvenancePopoverContent repoId={repoId} file={file} line={lineNumber} /> : null}
      </PopoverContent>
    </Popover>
  );
}
