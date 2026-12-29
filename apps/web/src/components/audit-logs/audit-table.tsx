"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Download, FileJson2 } from "lucide-react";
import { TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { AuditSettingsError } from "@/components/audit/settings-feedback";
import {
  AUDIT_LOG_COLUMNS,
  AuditSettingsTable,
  AuditSettingsTableSkeleton,
} from "@/components/audit/settings-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { formatSettingsTimestamp } from "@/components/settings/settings-timestamp";
import { handleApiError } from "@/lib/utils/error-handler";
import {
  AUDIT_CATEGORIES,
  buildAuditLogsExportUrl,
  buildAuditLogsRequestUrl,
  formatActionLabel,
  hasMetadata,
  matchesCategory,
  type AuditLogEntry,
} from "@/lib/audit-logs";
import { AuditLogMetadataDialog } from "./metadata-dialog";

interface AuditLogsTableProps {
  orgId: string;
  orgSlug: string;
  /** Server-rendered first page; skips the initial client fetch when present. */
  initialLogs?: AuditLogEntry[] | null;
  initialHasMore?: boolean;
  /** CSV export is owner-only; hides the Download button otherwise. */
  canExport?: boolean;
}

/** Displays the audit trail with category filtering and paginated results. */
export function AuditLogsTable({
  orgId,
  orgSlug,
  initialLogs,
  initialHasMore = false,
  canExport = false,
}: AuditLogsTableProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialPage = Math.max(1, Number.parseInt(searchParams.get("page") ?? "1", 10) || 1);

  const [page, setPage] = useState(initialPage);
  const [logs, setLogs] = useState<AuditLogEntry[] | null>(initialLogs ?? null);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [isLoading, setIsLoading] = useState(!initialLogs);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState("all");
  const [selectedLog, setSelectedLog] = useState<AuditLogEntry | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const hydratedRef = useRef(Boolean(initialLogs));

  const loadLogs = useCallback(async (targetOrgId: string, pageNum: number) => {
    setIsLoading(true);
    setError(null);
    let res: Response | undefined;
    try {
      res = await fetch(buildAuditLogsRequestUrl(targetOrgId, pageNum));
      if (!res.ok) throw new Error(`Request failed with status ${res.status}`);
      const json = await res.json();
      setLogs(Array.isArray(json.logs) ? json.logs : []);
      setHasMore(Boolean(json.pagination?.hasMore));
    } catch (err) {
      const message = await handleApiError(
        "Couldn't load audit logs",
        res ?? err,
        "Unable to load audit logs. Please try again."
      );
      setError(message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (hydratedRef.current) {
      hydratedRef.current = false;
      return;
    }
    loadLogs(orgId, page);
  }, [loadLogs, orgId, page]);

  const goToPage = useCallback(
    (nextPage: number) => {
      setPage(nextPage);
      router.replace(`/dashboard/${orgSlug}/settings/audit-logs?page=${nextPage}`, {
        scroll: false,
      });
    },
    [orgSlug, router]
  );

  // ponytail: category filter is client-side over the fetched page; move it
  // server-side (API category param) if filtered pages become sparse
  const visibleLogs = useMemo(
    () => (logs ?? []).filter((log) => matchesCategory(log.action, category)),
    [logs, category]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <p className="text-sm text-muted-foreground">
          Entries are read-only and appear newest first.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {canExport && (
            <Button
              variant="outline"
              size="sm"
              render={<a href={buildAuditLogsExportUrl(orgId)} download="audit_logs.csv" />}
            >
              <Download className="size-4" />
              Download CSV
            </Button>
          )}
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="w-full min-w-0 sm:w-48" aria-label="Filter by category">
              <SelectValue placeholder="Filter by category" />
            </SelectTrigger>
            <SelectContent>
              {AUDIT_CATEGORIES.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {error ? (
        <AuditSettingsError message={error} retry={() => loadLogs(orgId, page)} />
      ) : isLoading ? (
        <AuditSettingsTableSkeleton columns={AUDIT_LOG_COLUMNS} label="Loading audit events…" />
      ) : visibleLogs.length === 0 ? (
        <EmptyState
          heading="h3"
          className="rounded-xl border border-hairline bg-background"
          title="No audit events to show."
          description={
            category === "all"
              ? "Organization activity appears here as events are recorded."
              : "No actions match this filter on the current page."
          }
        />
      ) : (
        <AuditSettingsTable label="Organization audit events">
          <TableHeader className="bg-surface">
            <TableRow>
              {AUDIT_LOG_COLUMNS.map((column) => (
                <TableHead key={column} scope="col">
                  {column === "Details" ? <span className="sr-only">{column}</span> : column}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleLogs.map((log) => (
              <TableRow key={log.id}>
                <TableCell className="whitespace-nowrap text-muted-foreground text-xs tabular-nums">
                  {formatSettingsTimestamp(log.createdAt)}
                </TableCell>
                <TableCell>
                  {log.actor ? (
                    <div className="flex max-w-48 min-w-0 flex-col">
                      <span className="truncate font-medium text-foreground">
                        {log.actor.name || log.actor.githubUsername || log.actor.email}
                      </span>
                      <span className="truncate text-muted-foreground text-xs">
                        {log.actor.email}
                      </span>
                    </div>
                  ) : (
                    <Badge variant="outline" className="gap-1 font-medium text-muted-foreground">
                      System
                    </Badge>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex flex-col items-start gap-0.5">
                    <span className="font-medium text-foreground">
                      {formatActionLabel(log.action)}
                    </span>
                    <Badge variant="secondary" className="font-mono text-[11px] font-normal">
                      {log.action}
                    </Badge>
                  </div>
                </TableCell>
                <TableCell className="max-w-40">
                  <span
                    className="block truncate font-mono text-xs tabular-nums text-muted-foreground"
                    title={log.targetId ? `${log.targetType}: ${log.targetId}` : log.targetType}
                  >
                    {log.targetType}
                    {log.targetId ? `: ${log.targetId}` : ""}
                  </span>
                </TableCell>
                <TableCell>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={!hasMetadata(log)}
                    aria-label={
                      hasMetadata(log)
                        ? `View metadata for event ${log.id}`
                        : `No metadata for event ${log.id}`
                    }
                    onClick={() => {
                      setSelectedLog(log);
                      setDetailsOpen(true);
                    }}
                  >
                    <FileJson2 className="size-4" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </AuditSettingsTable>
      )}

      <nav
        aria-label="Audit log pagination"
        className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-3"
      >
        <span role="status" className="text-sm tabular-nums text-muted-foreground">
          Page {page}
          {logs ? ` · ${logs.length} events loaded` : ""}
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1 || isLoading || Boolean(error)}
            onClick={() => goToPage(page - 1)}
          >
            <ChevronLeft className="size-4" />
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!hasMore || isLoading || Boolean(error)}
            onClick={() => goToPage(page + 1)}
          >
            Next
            <ChevronRight className="size-4" />
          </Button>
        </div>
      </nav>

      <AuditLogMetadataDialog log={selectedLog} open={detailsOpen} onOpenChange={setDetailsOpen} />
    </div>
  );
}
