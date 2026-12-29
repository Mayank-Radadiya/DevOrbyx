"use client";

import { useCallback, useEffect, useState } from "react";
import { TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { AuditSettingsError } from "./settings-feedback";
import {
  AUDIT_PREVIEW_COLUMNS,
  AuditSettingsTable,
  AuditSettingsTableSkeleton,
} from "./settings-table";
import { formatSettingsTimestamp } from "@/components/settings/settings-timestamp";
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

/** Fetches the ledger preview and enables download when entries exist. */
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
      {error ? (
        <AuditSettingsError message={error} retry={load} />
      ) : isLoading ? (
        <AuditSettingsTableSkeleton
          columns={AUDIT_PREVIEW_COLUMNS}
          label="Loading audit preview…"
        />
      ) : !rows?.length ? (
        <EmptyState
          heading="h3"
          className="rounded-xl border border-hairline bg-background"
          title="No audit records found for this date range"
          description="Select a different date range to preview its entries."
        />
      ) : (
        <AuditSettingsTable label="Audit export preview">
          <TableHeader className="bg-surface">
            <TableRow>
              {AUDIT_PREVIEW_COLUMNS.map((column) => (
                <TableHead key={column} scope="col">
                  {column}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((entry) => (
              <TableRow key={entry.run_id}>
                <TableCell>
                  <span className="font-medium text-foreground">
                    {entry.authorizer ?? "System"}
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
                <TableCell className="text-muted-foreground text-xs tabular-nums">
                  {entry.cost}
                </TableCell>
                <TableCell className="text-muted-foreground text-xs">{entry.outcome}</TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground text-xs tabular-nums">
                  {formatSettingsTimestamp(entry.created_at)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </AuditSettingsTable>
      )}
    </div>
  );
}
