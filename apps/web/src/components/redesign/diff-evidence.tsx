import { FileText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export interface DiffLine {
  kind: "add" | "delete" | "context";
  text: string;
  oldNumber?: number;
  newNumber?: number;
}

export interface DiffEvidenceProps {
  filename: string;
  type: string;
  lines: readonly DiffLine[];
  className?: string;
}

const lineStyles = {
  add: "bg-diff-add text-success",
  delete: "bg-diff-del text-danger",
  context: "text-text-muted",
};

const markers = { add: "+", delete: "-", context: " " };
const prefixes = { add: "Added", delete: "Removed", context: "Unchanged" };

/** Displays a file diff with separate old and new line numbers and local scrolling. */
export function DiffEvidence({ filename, type, lines, className }: DiffEvidenceProps) {
  const additions = lines.filter(({ kind }) => kind === "add").length;
  const deletions = lines.filter(({ kind }) => kind === "delete").length;

  return (
    <figure className={cn("min-w-0 rounded-lg border border-hairline bg-panel text-caption", className)}>
      <figcaption className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2">
        <span className="flex min-w-0 items-center gap-2">
          <FileText aria-hidden="true" className="size-4 shrink-0 text-text-muted" />
          <code translate="no" className="wrap-anywhere">{filename}</code>
        </span>
        <span className="flex flex-wrap items-center gap-2 tabular-nums">
          <Badge variant="secondary">{type}</Badge>
          <span className="font-mono" aria-label={`${additions} additions, ${deletions} deletions`}>
            <span aria-hidden="true" className="text-success">+{additions}</span>{" "}
            <span aria-hidden="true" className="text-danger">-{deletions}</span>
          </span>
        </span>
      </figcaption>
      <div
        role="region"
        aria-label={`Diff for ${filename}`}
        tabIndex={0}
        className="overflow-x-auto overscroll-x-contain rounded-b-lg border-t border-hairline font-mono tabular-nums"
      >
        <div className="grid w-max min-w-full grid-cols-[minmax(3ch,auto)_minmax(3ch,auto)_1ch_1fr] gap-x-2">
          {lines.map(({ oldNumber, newNumber, kind, text }, index) => (
            <div
              key={index}
              className={cn("col-span-4 grid grid-cols-subgrid px-3 py-0.5", lineStyles[kind])}
            >
              <span title="Old line number" className="text-right text-text-muted">{oldNumber}</span>
              <span title="New line number" className="text-right text-text-muted">{newNumber}</span>
              <span aria-hidden="true">{markers[kind]}</span>
              <code translate="no" className="whitespace-pre text-text">
                <span className="sr-only">{prefixes[kind]} </span>{text}
              </code>
            </div>
          ))}
        </div>
      </div>
    </figure>
  );
}
