"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Download, FileJson2, Loader2, ScrollText } from "lucide-react";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { formatAuditTimestamp } from "@/lib/date-utils";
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
  /** CSV export is owner-only; hides the Download button otherwise. */
  canExport?: boolean;
}

export function AuditLogsTable({
  orgId,
  orgSlug,
  initialLogs,
  canExport = false,
}: AuditLogsTableProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialPage = Math.max(1, Number.parseInt(searchParams.get("page") ?? "1", 10) || 1);

  const [page, setPage] = useState(initialPage);
  const [logs, setLogs] = useState<AuditLogEntry[] | null>(initialLogs ?? null);
  const [hasMore, setHasMore] = useState(false);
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
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-muted-foreground text-xs">
          Newest first. Entries are immutable and cannot be edited or deleted.
        </p>
        <div className="flex items-center gap-2">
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
            <SelectTrigger className="w-full sm:w-48" aria-label="Filter by category">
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

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Timestamp</TableHead>
            <TableHead>Actor</TableHead>
            <TableHead>Action</TableHead>
            <TableHead>Target</TableHead>
            <TableHead className="w-12">
              <span className="sr-only">Details</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {error ? (
            <TableRow>
              <TableCell colSpan={5}>
                <div className="flex flex-col items-center gap-3 py-8 text-center">
                  <p className="text-muted-foreground text-sm">{error}</p>
                  <Button variant="outline" size="sm" onClick={() => loadLogs(orgId, page)}>
                    Retry
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ) : isLoading ? (
            Array.from({ length: 3 }).map((_, i) => (
              <TableRow key={`loading-${i}`}>
                <TableCell colSpan={5} className="py-5">
                  <span className="flex items-center gap-2 text-muted-foreground text-sm">
                    <Loader2 className="size-3.5 animate-spin" />
                    Loading audit events…
                  </span>
                </TableCell>
              </TableRow>
            ))
          ) : visibleLogs.length === 0 ? (
            <TableRow>
              <TableCell colSpan={5}>
                <div className="flex flex-col items-center gap-1 py-8 text-center">
                  <ScrollText className="text-muted-foreground/60 size-6" />
                  <p className="text-muted-foreground text-sm">No audit events to show.</p>
                  {category !== "all" && (
                    <p className="text-muted-foreground/80 text-xs">
                      No actions match this filter on the current page.
                    </p>
                  )}
                </div>
              </TableCell>
            </TableRow>
          ) : (
            visibleLogs.map((log) => (
              <TableRow key={log.id}>
                <TableCell className="whitespace-nowrap text-muted-foreground text-xs">
                  {formatAuditTimestamp(log.createdAt)}
                </TableCell>
                <TableCell>
                  {log.actor ? (
                    <div className="flex min-w-0 flex-col">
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
                  <span className="block truncate font-mono text-xs text-muted-foreground">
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
            ))
          )}
        </TableBody>
      </Table>

      <div className="flex items-center justify-between border-t border-border/60 pt-3">
        <span className="text-muted-foreground text-xs">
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
      </div>

      <AuditLogMetadataDialog log={selectedLog} open={detailsOpen} onOpenChange={setDetailsOpen} />
    </div>
  );
}
