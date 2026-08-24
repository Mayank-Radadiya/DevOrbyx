"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ShieldAlert,
  AlertTriangle,
  Info,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Sparkles,
  ShieldCheck,
  RotateCcw,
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatAuditTimestamp } from "@/lib/date-utils";
import {
  buildSecurityLogsRequestUrl,
  buildSecurityPath,
  normalizeSeverity,
  parseSecurityFilters,
  SEVERITY_OPTIONS,
  type GuardrailViolationLog,
  type SecurityGuardrailOption,
  type SecurityRepoOption,
} from "@/lib/security";
import { ViolationDetailSheet } from "./violation-detail-sheet";

interface ViolationTableProps {
  orgId: string;
  orgSlug: string;
  repos: SecurityRepoOption[];
  guardrails: SecurityGuardrailOption[];
  initialLogs?: GuardrailViolationLog[] | null;
  initialTotal?: number;
}

export function ViolationTable({
  orgId,
  orgSlug,
  repos,
  guardrails,
  initialLogs = null,
  initialTotal = 0,
}: ViolationTableProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const filters = parseSecurityFilters(searchParams);

  const [logs, setLogs] = useState<GuardrailViolationLog[] | null>(initialLogs);
  const [total, setTotal] = useState(initialTotal);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(!initialLogs);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  // Selected violation for side sheet details view
  const [selectedViolation, setSelectedViolation] = useState<GuardrailViolationLog | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  // Fetch violation logs whenever filters or orgId change
  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError(null);

    fetch(buildSecurityLogsRequestUrl(orgId, filters))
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
  }, [orgId, filters.severity, filters.repoId, filters.guardrailId, filters.page, retryToken]);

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

  const handleViewDetails = (violation: GuardrailViolationLog) => {
    setSelectedViolation(violation);
    setSheetOpen(true);
  };

  const renderSeverityBadge = (severity: string) => {
    const norm = normalizeSeverity(severity);
    switch (norm) {
      case "critical":
      case "strict":
        return (
          <Badge
            variant="destructive"
            className="font-semibold text-xs inline-flex items-center gap-1"
            data-testid="badge-critical"
          >
            <ShieldAlert className="size-3" />
            <span>Critical</span>
          </Badge>
        );
      case "warning":
        return (
          <Badge
            variant="outline"
            className="border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 font-semibold text-xs inline-flex items-center gap-1"
            data-testid="badge-warning"
          >
            <AlertTriangle className="size-3" />
            <span>Warning</span>
          </Badge>
        );
      case "info":
      default:
        return (
          <Badge
            variant="secondary"
            className="bg-blue-500/10 text-blue-600 dark:text-blue-400 font-semibold text-xs inline-flex items-center gap-1"
            data-testid="badge-info"
          >
            <Info className="size-3" />
            <span>Info</span>
          </Badge>
        );
    }
  };

  const hasActiveFilters =
    (filters.severity && filters.severity !== "all") ||
    (filters.repoId && filters.repoId !== "all") ||
    (filters.guardrailId && filters.guardrailId !== "all");

  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <div className="space-y-4" data-testid="violations-table-container">
      {/* Interactive Filtering Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {/* Severity Filter */}
          <Select
            value={filters.severity}
            onValueChange={(val) => updateFilters({ severity: val })}
          >
            <SelectTrigger
              className="w-full sm:w-40 text-xs"
              aria-label="Filter by severity"
              data-testid="severity-filter"
            >
              <SelectValue placeholder="All Severities" />
            </SelectTrigger>
            <SelectContent>
              {SEVERITY_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value} className="text-xs">
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Repository Filter */}
          <Select value={filters.repoId} onValueChange={(val) => updateFilters({ repoId: val })}>
            <SelectTrigger
              className="w-full sm:w-48 text-xs"
              aria-label="Filter by repository"
              data-testid="repo-filter"
            >
              <SelectValue placeholder="All Repositories" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">
                All Repositories
              </SelectItem>
              {repos.map((r) => (
                <SelectItem key={r.id} value={r.id} className="text-xs">
                  {r.fullName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Guardrail Policy Filter */}
          <Select
            value={filters.guardrailId}
            onValueChange={(val) => updateFilters({ guardrailId: val })}
          >
            <SelectTrigger
              className="w-full sm:w-48 text-xs"
              aria-label="Filter by guardrail"
              data-testid="guardrail-filter"
            >
              <SelectValue placeholder="All Guardrails" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">
                All Guardrails
              </SelectItem>
              {guardrails.map((g) => (
                <SelectItem key={g.id} value={g.id} className="text-xs">
                  {g.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Reset Filters CTA */}
          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={resetFilters}
              className="h-9 text-xs text-muted-foreground hover:text-foreground"
              data-testid="clear-filters-btn"
            >
              <FilterX className="size-3.5 mr-1" />
              Clear Filters
            </Button>
          )}
        </div>

        {/* Results Counter */}
        <div className="text-xs text-muted-foreground">
          {isLoading ? (
            <span className="flex items-center gap-1.5">
              <Loader2 className="size-3 animate-spin" />
              Updating...
            </span>
          ) : (
            <span>
              Showing {logs ? logs.length : 0} of {total} {total === 1 ? "violation" : "violations"}
            </span>
          )}
        </div>
      </div>

      {/* Error state with retry */}
      {error && (
        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-6 text-center text-sm text-destructive">
          <p>{error}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setRetryToken((t) => t + 1)}
            className="text-xs"
          >
            <RotateCcw className="size-3.5 mr-1.5" />
            Retry
          </Button>
        </div>
      )}

      {/* Violations Table or Empty States */}
      {!error && (
        <div className="rounded-lg border border-border/80 overflow-hidden bg-card">
          <Table data-testid="violations-table">
            <TableHeader className="bg-muted/40">
              <TableRow>
                <TableHead className="w-[170px] text-xs font-semibold">Time</TableHead>
                <TableHead className="w-[180px] text-xs font-semibold">Repo</TableHead>
                <TableHead className="text-xs font-semibold">Guardrail</TableHead>
                <TableHead className="w-[120px] text-xs font-semibold">Severity</TableHead>
                <TableHead className="w-[120px] text-xs font-semibold">Context</TableHead>
                <TableHead className="w-[110px] text-right text-xs font-semibold">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && !logs ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-32 text-center text-sm text-muted-foreground">
                    <div className="flex items-center justify-center gap-2">
                      <Loader2 className="size-4 animate-spin text-primary" />
                      <span>Loading guardrail violation logs...</span>
                    </div>
                  </TableCell>
                </TableRow>
              ) : !logs || logs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-12 text-center">
                    {hasActiveFilters ? (
                      <div
                        className="flex flex-col items-center justify-center gap-2 text-muted-foreground"
                        data-testid="empty-filtered-state"
                      >
                        <FilterX className="size-8 text-muted-foreground/60" />
                        <p className="font-semibold text-foreground">
                          No violations match your current filters
                        </p>
                        <p className="text-xs">
                          Try adjusting or clearing your filters to see more results.
                        </p>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={resetFilters}
                          className="mt-2 text-xs"
                        >
                          Clear All Filters
                        </Button>
                      </div>
                    ) : (
                      <div
                        className="flex flex-col items-center justify-center gap-3 py-6 text-center"
                        data-testid="celebratory-empty-state"
                      >
                        <div className="flex size-14 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-500 ring-8 ring-emerald-500/5">
                          <ShieldCheck className="size-8" />
                        </div>
                        <div className="space-y-1">
                          <h3 className="text-lg font-bold tracking-tight text-foreground flex items-center justify-center gap-1.5">
                            <span>Congratulations, your code is secure!</span>
                            <Sparkles className="size-4 text-emerald-500" />
                          </h3>
                          <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                            No guardrail violations have been detected across your repositories.
                            Project Brain is actively monitoring all PRs.
                          </p>
                        </div>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ) : (
                logs.map((violation) => (
                  <TableRow
                    key={violation.id}
                    className="hover:bg-muted/30 transition-colors"
                    data-testid={`violation-row-${violation.id}`}
                  >
                    <TableCell className="font-mono text-xs text-muted-foreground whitespace-nowrap">
                      {formatAuditTimestamp(violation.createdAt)}
                    </TableCell>

                    <TableCell className="font-medium text-xs text-foreground truncate max-w-[180px]">
                      <span title={violation.repoName}>{violation.repoName}</span>
                    </TableCell>

                    <TableCell className="text-xs font-medium text-foreground">
                      <span title={violation.guardrailName}>{violation.guardrailName}</span>
                    </TableCell>

                    <TableCell>{renderSeverityBadge(violation.severity)}</TableCell>

                    <TableCell className="text-xs">
                      {violation.prNumber ? (
                        <a
                          href={
                            violation.prUrl ||
                            `https://github.com/${violation.repoName}/pull/${violation.prNumber}`
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-primary hover:underline font-mono"
                          data-testid={`pr-link-${violation.id}`}
                        >
                          <GitPullRequest className="size-3.5" />
                          <span>{`#${violation.prNumber}`}</span>
                          <ExternalLink className="size-3 text-muted-foreground" />
                        </a>
                      ) : (
                        <span className="text-muted-foreground font-mono text-[11px]">
                          Push Scan
                        </span>
                      )}
                    </TableCell>

                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleViewDetails(violation)}
                        className="h-8 text-xs text-primary hover:text-primary hover:bg-primary/10 font-medium"
                        data-testid={`view-details-btn-${violation.id}`}
                      >
                        View Details
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Pagination Controls */}
      {total > 20 && (
        <div className="flex items-center justify-between pt-2">
          <p className="text-xs text-muted-foreground">
            Page {filters.page} of {totalPages}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={filters.page <= 1 || isLoading}
              onClick={() => updateFilters({ page: Math.max(1, filters.page - 1) })}
              className="h-8 text-xs"
              data-testid="pagination-prev"
            >
              <ChevronLeft className="size-3.5 mr-1" />
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!hasMore && filters.page >= totalPages}
              onClick={() => updateFilters({ page: filters.page + 1 })}
              className="h-8 text-xs"
              data-testid="pagination-next"
            >
              Next
              <ChevronRight className="size-3.5 ml-1" />
            </Button>
          </div>
        </div>
      )}

      {/* Side Sheet Detail View */}
      <ViolationDetailSheet
        violation={selectedViolation}
        orgSlug={orgSlug}
        open={sheetOpen}
        onOpenChange={setSheetOpen}
      />
    </div>
  );
}
