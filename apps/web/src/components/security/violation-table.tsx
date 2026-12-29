"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  GitPullRequest,
  FilterX,
} from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  buildSecurityLogsRequestUrl,
  buildSecurityPath,
  parseSecurityFilters,
  SEVERITY_OPTIONS,
  type GuardrailViolationLog,
  type SecurityGuardrailOption,
  type SecurityRepoOption,
} from "@/lib/security";
import { ViolationDetailSheet, ViolationSeverityBadge, ViolationTimestamp } from "./violation-detail-sheet";

interface ViolationTableProps {
  orgId: string;
  orgSlug: string;
  canManageGuardrails: boolean;
  repos: SecurityRepoOption[];
  guardrails: SecurityGuardrailOption[];
  initialLogs?: GuardrailViolationLog[] | null;
  initialTotal?: number;
}

function filterClass(value: string) {
  return cn(
    "min-w-0 motion-reduce:[&>svg]:transition-none",
    value !== "all" && "border-primary font-medium text-primary forced-colors:border-[Highlight]"
  );
}

/** Filters and pages the workspace violation log and opens the evidence for a finding. */
export function ViolationTable({
  orgId,
  orgSlug,
  canManageGuardrails,
  repos,
  guardrails,
  initialLogs = null,
  initialTotal = 0,
}: ViolationTableProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const filters = parseSecurityFilters(searchParams);
  const requestUrl = buildSecurityLogsRequestUrl(orgId, filters);

  const [logs, setLogs] = useState<GuardrailViolationLog[] | null>(initialLogs);
  const [total, setTotal] = useState(initialTotal);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(!initialLogs);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  // Selected violation for side sheet details view
  const [selectedViolation, setSelectedViolation] = useState<GuardrailViolationLog | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const detailTrigger = useRef<HTMLButtonElement | null>(null);

  // Fetch violation logs whenever filters or orgId change
  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError(null);

    fetch(requestUrl)
      .then(async (res) => {
        if (!res.ok) throw new Error(`Request failed with status ${res.status}`);
        return res.json();
      })
      .then((json) => {
        if (cancelled) return;
        const rows = Array.isArray(json.logs)
          ? json.logs
          : Array.isArray(json.data)
            ? json.data
            : [];
        setLogs(rows);
        setTotal(Number(json.pagination?.total ?? rows.length));
        setHasMore(Boolean(json.pagination?.hasMore));
      })
      .catch(() => {
        if (!cancelled) setError("Unable to load security violation logs. Please try again.");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [requestUrl, retryToken]);

  /**
   * Pushes updated filter state to the URL search params and resets to page 1.
   */
  const updateFilters = useCallback(
    (updates: Partial<{ severity: string; repoId: string; guardrailId: string; page: number }>) => {
      const next = { ...filters, ...updates };
      if (
        updates.severity !== undefined ||
        updates.repoId !== undefined ||
        updates.guardrailId !== undefined
      ) {
        next.page = 1;
      }
      router.push(buildSecurityPath(orgSlug, next), { scroll: false });
    },
    [filters, orgSlug, router]
  );

  const resetFilters = useCallback(() => {
    router.push(
      buildSecurityPath(orgSlug, { severity: "all", repoId: "all", guardrailId: "all", page: 1 }),
      {
        scroll: false,
      }
    );
  }, [orgSlug, router]);

  const handleViewDetails = (violation: GuardrailViolationLog, trigger: HTMLButtonElement) => {
    detailTrigger.current = trigger;
    setSelectedViolation(violation);
    setSheetOpen(true);
  };

  const hasActiveFilters =
    (filters.severity && filters.severity !== "all") ||
    (filters.repoId && filters.repoId !== "all") ||
    (filters.guardrailId && filters.guardrailId !== "all");

  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <div className="min-w-0 space-y-4" data-testid="violations-table-container">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div role="group" aria-label="Violation filters" className="grid w-full min-w-0 gap-2 sm:w-auto sm:grid-cols-[repeat(3,minmax(0,11rem))_auto]">
          <Select value={filters.severity} onValueChange={(val) => updateFilters({ severity: val })}>
            <SelectTrigger
              className={filterClass(filters.severity)}
              aria-label="Filter by severity"
              data-testid="severity-filter"
            >
              <SelectValue placeholder="All Severities" />
            </SelectTrigger>
            <SelectContent>
              {SEVERITY_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={filters.repoId} onValueChange={(val) => updateFilters({ repoId: val })}>
            <SelectTrigger
              className={filterClass(filters.repoId)}
              aria-label="Filter by repository"
              data-testid="repo-filter"
            >
              <SelectValue placeholder="All Repositories" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Repositories</SelectItem>
              {repos.map((repo) => (
                <SelectItem key={repo.id} value={repo.id} className="wrap-anywhere">{repo.fullName}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={filters.guardrailId} onValueChange={(val) => updateFilters({ guardrailId: val })}>
            <SelectTrigger
              className={filterClass(filters.guardrailId)}
              aria-label="Filter by guardrail"
              data-testid="guardrail-filter"
            >
              <SelectValue placeholder="All Guardrails" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Guardrails</SelectItem>
              {guardrails.map((guardrail) => (
                <SelectItem key={guardrail.id} value={guardrail.id} className="wrap-anywhere">{guardrail.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {hasActiveFilters && (
            <Button variant="ghost" size="sm" onClick={resetFilters} data-testid="clear-filters-btn">
              <FilterX aria-hidden="true" className="size-4" />
              Clear Filters
            </Button>
          )}
        </div>

        <p role="status" className="text-caption text-text-muted tabular-nums">
          {isLoading
            ? "Updating violations…"
            : error
              ? ""
              : `Showing ${logs?.length ?? 0} of ${total} ${total === 1 ? "violation" : "violations"}`}
        </p>
      </div>

      {error ? (
        <Alert variant="destructive" className="flex flex-wrap items-center justify-between gap-3">
          <AlertDescription>{error}</AlertDescription>
          <Button variant="outline" onClick={() => setRetryToken((token) => token + 1)}>
            Retry
          </Button>
        </Alert>
      ) : (
        <div className="min-w-0 rounded-xl border border-hairline bg-panel">
          {isLoading && !logs ? (
            <div aria-hidden="true" className="divide-y divide-hairline">
              {Array.from({ length: 5 }, (_, row) => (
                <div key={row} className="flex min-h-12 items-center gap-4 px-4">
                  <Skeleton className="h-4 w-28 motion-reduce:animate-none" />
                  <Skeleton className="h-4 w-40 max-w-1/2 motion-reduce:animate-none" />
                </div>
              ))}
            </div>
          ) : !logs?.length ? (
            hasActiveFilters ? (
              <EmptyState
                title="No violations match your current filters"
                description="Try another repository, guardrail, or severity."
                action={<Button variant="outline" size="sm" onClick={resetFilters}>Clear All Filters</Button>}
                data-testid="empty-filtered-state"
              />
            ) : (
              <EmptyState
                title="No guardrail violations recorded"
                description="No guardrail violations have been detected across your repositories."
                data-testid="celebratory-empty-state"
              />
            )
          ) : (
            <Table
              data-testid="violations-table"
              aria-label="Guardrail violations"
              className="tabular-nums"
              render={
                <div
                  role="region"
                  aria-label="Guardrail violation rows"
                  tabIndex={0}
                  className="rounded-xl focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                />
              }
            >
              <TableHeader className="bg-surface">
                <TableRow className="border-hairline">
                  <TableHead scope="col" className="ps-4">Time</TableHead>
                  <TableHead scope="col">Repo</TableHead>
                  <TableHead scope="col">Guardrail</TableHead>
                  <TableHead scope="col">Severity</TableHead>
                  <TableHead scope="col">Context</TableHead>
                  <TableHead scope="col" className="pe-4 text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map((violation) => (
                  <TableRow key={violation.id} className="border-hairline" data-testid={`violation-row-${violation.id}`}>
                    <TableCell className="ps-4 text-caption text-text-muted">
                      <ViolationTimestamp value={violation.createdAt} />
                    </TableCell>
                    <TableCell className="max-w-44 truncate font-medium" title={violation.repoName}>
                      {violation.repoName}
                    </TableCell>
                    <TableCell className="max-w-56 truncate" title={violation.guardrailName}>
                      {violation.guardrailName}
                    </TableCell>
                    <TableCell><ViolationSeverityBadge severity={violation.severity} /></TableCell>
                    <TableCell>
                      {violation.prNumber ? (
                        <a
                          href={violation.prUrl || `https://github.com/${violation.repoName}/pull/${violation.prNumber}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-(--target) items-center gap-1 rounded-sm font-mono text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                          data-testid={`pr-link-${violation.id}`}
                        >
                          <GitPullRequest aria-hidden="true" className="size-4" />
                          <span>{`#${violation.prNumber}`}</span>
                          <ExternalLink aria-hidden="true" className="size-3" />
                        </a>
                      ) : (
                        <span className="text-caption text-text-muted">Push Scan</span>
                      )}
                    </TableCell>
                    <TableCell className="pe-4 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={(event) => handleViewDetails(violation, event.currentTarget)}
                        className="min-h-(--target) text-primary hover:text-primary"
                        data-testid={`view-details-btn-${violation.id}`}
                      >
                        View Details
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      )}

      {total > 20 && (
        <nav aria-label="Violation pagination" className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-caption text-text-muted tabular-nums">Page {filters.page} of {totalPages}</p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={filters.page <= 1 || isLoading}
              onClick={() => updateFilters({ page: Math.max(1, filters.page - 1) })}
              data-testid="pagination-prev"
            >
              <ChevronLeft aria-hidden="true" className="size-4" />
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!hasMore && filters.page >= totalPages}
              onClick={() => updateFilters({ page: filters.page + 1 })}
              data-testid="pagination-next"
            >
              Next
              <ChevronRight aria-hidden="true" className="size-4" />
            </Button>
          </div>
        </nav>
      )}

      <ViolationDetailSheet
        violation={selectedViolation}
        orgSlug={orgSlug}
        canManageGuardrails={canManageGuardrails}
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        returnFocus={detailTrigger}
      />
    </div>
  );
}
