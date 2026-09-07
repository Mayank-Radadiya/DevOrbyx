"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, ScrollText } from "lucide-react";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { formatAuditTimestamp } from "@/lib/date-utils";
import { buildAuditLedgerPreviewUrl, type AuditLedgerEntry } from "@/lib/audit-logs";
import { handleApiError } from "@/lib/utils/error-handler";

export interface AuditPreviewTableProps {
  orgId: string;
  from?: string;
  to?: string;
  /** Bubble row count up so the parent can disable Download on empty. */
  onCountChange?: (count: number) => void;
}

/** Ledger rows arrive as a bare JSON array; preview shows the first 20. */
export function parseLedgerPreview(json: unknown): AuditLedgerEntry[] {
  return Array.isArray(json) ? (json as AuditLedgerEntry[]).slice(0, 20) : [];
}

function planSummaryOf(entry: AuditLedgerEntry): string {
  if (entry.plan === null || entry.plan === undefined) return "—";
  const raw = typeof entry.plan === "string" ? entry.plan : JSON.stringify(entry.plan);
  return raw.length > 80 ? `${raw.slice(0, 80)}…` : raw;
}

export function AuditPreviewTable({
  orgId,
  from,
  to,
  onCountChange,
}: AuditPreviewTableProps): React.ReactElement {
  const [rows, setRows] = useState<AuditLedgerEntry[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    let res: Response | undefined;
    try {
      res = await fetch(buildAuditLedgerPreviewUrl(orgId, { from, to }));
      if (!res.ok) throw new Error(`Request failed with status ${res.status}`);
      const preview = parseLedgerPreview(await res.json());
      setRows(preview);
      onCountChange?.(preview.length);
    } catch (err) {
      const message = await handleApiError(
        "Couldn't load audit preview",
        res ?? err,
        "Unable to load audit preview. Please try again."
      );
      setError(message);
      onCountChange?.(0);
    } finally {
      setIsLoading(false);
    }
  }, [orgId, from, to, onCountChange]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div data-testid="audit-preview-table">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Authorizer</TableHead>
            <TableHead>Plan summary</TableHead>
            <TableHead>Changed</TableHead>
            <TableHead>Cost</TableHead>
            <TableHead>Outcome</TableHead>
            <TableHead className="whitespace-nowrap text-muted-foreground text-xs">
              Timestamp
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {error ? (
            <TableRow>
              <TableCell colSpan={6}>
                <div className="flex flex-col items-center gap-3 py-8 text-center">
                  <p className="text-muted-foreground text-sm">{error}</p>
                  <Button variant="outline" size="sm" onClick={load}>
                    Retry
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ) : isLoading ? (
            <TableRow>
              <TableCell colSpan={6} className="py-5">
                <span className="flex items-center gap-2 text-muted-foreground text-sm">
                  <Loader2 className="size-3.5 animate-spin" />
                  Loading audit preview…
                </span>
              </TableCell>
            </TableRow>
          ) : (rows ?? []).length === 0 ? (
            <TableRow>
              <TableCell colSpan={6}>
                <div className="flex flex-col items-center gap-1 py-8 text-center">
                  <ScrollText className="text-muted-foreground/60 size-6" />
                  <p className="text-muted-foreground text-sm">
                    No audit records found for this date range
                  </p>
                </div>
              </TableCell>
            </TableRow>
          ) : (
            (rows ?? []).map((entry) => (
              <TableRow key={entry.run_id}>
                <TableCell>
                  <span className="font-medium text-foreground">
                    {entry.authorizer ?? "system@devorbit.com"}
                  </span>
                </TableCell>
                <TableCell>
                  <span
                    className="block max-w-56 truncate font-medium text-foreground"
                    title={planSummaryOf(entry)}
                  >
                    {planSummaryOf(entry)}
                  </span>
                </TableCell>
                <TableCell className="max-w-56">
                  <span
                    className="block truncate text-muted-foreground text-xs"
                    title={entry.changes || "—"}
                  >
                    {entry.changes || "—"}
                  </span>
                </TableCell>
                <TableCell className="text-muted-foreground text-xs">{entry.cost}</TableCell>
                <TableCell className="text-muted-foreground text-xs">{entry.outcome}</TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground text-xs">
                  {formatAuditTimestamp(entry.created_at)}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
