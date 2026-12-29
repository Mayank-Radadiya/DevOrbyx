"use client";

import React, { useCallback, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import {
  Sparkles,
  ExternalLink,
  GitPullRequest,
  RotateCcw,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Clock,
  FileCode2,
  ShieldAlert,
  Info,
  FilterX,
  Search,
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
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toastManager } from "@/components/ui/toast";
import type { RemediationTaskItem } from "@/lib/validations/remediation";

export interface RemediationTaskTableProps {
  orgId: string;
  repoId: string;
  orgSlug: string;
  initialTasks: RemediationTaskItem[];
  canTrigger: boolean;
  /** Polling interval in ms (default 3000ms). */
  pollInterval?: number;
}

const TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes threshold for stale workflows

const taskDateTime = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
  timeZone: "UTC",
});

function formatTaskTimestamp(timestamp: string): string {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? "" : `${taskDateTime.format(date)} UTC`;
}

/**
 * Evaluates whether a task has been stuck in generating/pending for >15 minutes.
 */
export function isTaskTimedOut(task: RemediationTaskItem): boolean {
  if (task.status !== "pending" && task.status !== "generating") {
    return false;
  }
  const createdTime = new Date(task.createdAt).getTime();
  if (isNaN(createdTime)) return false;
  return Date.now() - createdTime > TIMEOUT_MS;
}

/** Lists remediation tasks and presents retry controls to authorized viewers. */
export function RemediationTaskTable({
  orgId,
  repoId,
  orgSlug,
  initialTasks,
  canTrigger,
  pollInterval = 3000,
}: RemediationTaskTableProps) {
  const [tasks, setTasks] = useState<RemediationTaskItem[]>(initialTasks);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [retryingTaskId, setRetryingTaskId] = useState<string | null>(null);
  const [selectedErrorTask, setSelectedErrorTask] = useState<RemediationTaskItem | null>(null);
  const [, startTransition] = useTransition();

  // Check if any task is actively running and not timed out
  const hasActiveTasks = tasks.some(
    (t) => (t.status === "pending" || t.status === "generating") && !isTaskTimedOut(t)
  );

  const fetchTasks = useCallback(async () => {
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/remediations`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = (await res.json()) as { tasks?: RemediationTaskItem[] };
        if (Array.isArray(data.tasks)) {
          startTransition(() => {
            setTasks(data.tasks ?? []);
          });
        }
      }
    } catch {
      // Ignore background polling network dropouts
    }
  }, [orgId, repoId]);

  // Live status polling: polls every 3000ms when pending or generating tasks exist
  useEffect(() => {
    if (!hasActiveTasks) return;

    const timer = setInterval(() => {
      void fetchTasks();
    }, pollInterval);

    return () => clearInterval(timer);
  }, [hasActiveTasks, pollInterval, fetchTasks]);

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    try {
      await fetchTasks();
      toastManager.add({ title: "Tasks updated", type: "info" });
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleRetry = async (taskId: string) => {
    setRetryingTaskId(taskId);
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/remediations/${taskId}/retry`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const data = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !data.success) {
        toastManager.add({
          title: "Retry failed",
          description: data.error || "Could not restart auto-fix workflow.",
          type: "error",
        });
        return;
      }
      toastManager.add({
        title: "Fix restarted",
        description: "AI auto-remediation has been triggered again.",
        type: "success",
      });
      await fetchTasks();
    } finally {
      setRetryingTaskId(null);
    }
  };

  // Filter tasks by status and search query
  const filteredTasks = tasks.filter((t) => {
    const timedOut = isTaskTimedOut(t);
    const effectiveStatus = timedOut ? "timed_out" : t.status;

    if (statusFilter !== "all" && effectiveStatus !== statusFilter) {
      return false;
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const fileMatch = t.violation?.filePath?.toLowerCase().includes(q);
      const ruleMatch = t.violation?.guardrailName?.toLowerCase().includes(q);
      const msgMatch = t.violation?.message?.toLowerCase().includes(q);
      return Boolean(fileMatch || ruleMatch || msgMatch);
    }

    return true;
  });

  const renderStatusBadge = (task: RemediationTaskItem, includeTestId = true) => {
    const timedOut = isTaskTimedOut(task);

    if (timedOut) {
      return (
        <Badge
          variant="outline"
          className="border-hairline bg-tint-warning text-warning font-semibold text-xs inline-flex items-center gap-1"
          data-testid={includeTestId ? `badge-status-${task.id}` : undefined}
        >
          <Clock className="size-3" />
          <span>Timed Out</span>
        </Badge>
      );
    }

    switch (task.status) {
      case "generating":
        return (
          <Badge
            variant="outline"
            className="border-hairline bg-tint-accent text-primary font-semibold text-xs inline-flex items-center gap-1.5 animate-pulse motion-reduce:animate-none"
            data-testid={includeTestId ? `badge-status-${task.id}` : undefined}
          >
            <Loader2 className="size-3 animate-spin motion-reduce:animate-none text-primary" />
            <span>Generating...</span>
          </Badge>
        );
      case "pending":
        return (
          <Badge
            variant="secondary"
            className="bg-muted text-muted-foreground font-semibold text-xs inline-flex items-center gap-1"
            data-testid={includeTestId ? `badge-status-${task.id}` : undefined}
          >
            <Clock className="size-3" />
            <span>Pending</span>
          </Badge>
        );
      case "committed":
        return (
          <Badge
            variant="outline"
            className="border-hairline bg-tint-success text-success font-semibold text-xs inline-flex items-center gap-1"
            data-testid={includeTestId ? `badge-status-${task.id}` : undefined}
          >
            <CheckCircle2 className="size-3" />
            <span>Committed</span>
          </Badge>
        );
      case "failed":
        return (
          <Badge
            variant="destructive"
            className="font-semibold text-xs inline-flex items-center gap-1"
            data-testid={includeTestId ? `badge-status-${task.id}` : undefined}
          >
            <AlertCircle className="size-3" />
            <span>Failed</span>
          </Badge>
        );
      default:
        return (
          <Badge
            variant="secondary"
            className="text-xs"
            data-testid={includeTestId ? `badge-status-${task.id}` : undefined}
          >
            {task.status}
          </Badge>
        );
    }
  };

  const hasFilters = statusFilter !== "all" || searchQuery.trim().length > 0;

  return (
    <TooltipProvider>
      <div className="space-y-4" data-testid="remediation-task-table-container">
        {/* Filtering & Actions Controls */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {/* Search Input */}
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input
                placeholder="Search file or rule..."
                aria-label="Search remediation tasks"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 text-xs h-9"
                data-testid="search-remediations-input"
              />
            </div>

            {/* Status Filter */}
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger
                className="w-full sm:w-40 text-xs h-9"
                aria-label="Filter by status"
                data-testid="status-filter"
              >
                <SelectValue placeholder="All Statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">
                  All Statuses
                </SelectItem>
                <SelectItem value="pending" className="text-xs">
                  Pending
                </SelectItem>
                <SelectItem value="generating" className="text-xs">
                  Generating
                </SelectItem>
                <SelectItem value="committed" className="text-xs">
                  Committed
                </SelectItem>
                <SelectItem value="failed" className="text-xs">
                  Failed
                </SelectItem>
                <SelectItem value="timed_out" className="text-xs">
                  Timed Out
                </SelectItem>
              </SelectContent>
            </Select>

            {/* Clear Filters CTA */}
            {hasFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setStatusFilter("all");
                  setSearchQuery("");
                }}
                className="h-9 text-xs text-muted-foreground hover:text-foreground"
                data-testid="clear-filters-btn"
              >
                <FilterX className="size-3.5 mr-1" />
                Clear
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {hasActiveTasks && (
              <span className="flex items-center gap-1.5 text-xs text-primary font-medium">
                <Loader2 className="size-3 animate-spin motion-reduce:animate-none" />
                Live Polling Active
              </span>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={handleManualRefresh}
              disabled={isRefreshing}
              className="h-9 text-xs"
              data-testid="refresh-tasks-btn"
            >
              <RotateCcw
                className={`size-3.5 mr-1.5 ${isRefreshing ? "animate-spin motion-reduce:animate-none" : ""}`}
              />
              Refresh
            </Button>
          </div>
        </div>

        {/* Remediations Table */}
        <div className="min-w-0 rounded-xl border border-hairline bg-panel">
          <Table className="table-fixed" data-testid="remediations-table">
            <TableHeader className="bg-surface">
              <TableRow>
                <TableHead className="hidden w-36 lg:table-cell">Date/Time</TableHead>
                <TableHead className="whitespace-normal lg:w-48">Violation Rule</TableHead>
                <TableHead className="hidden lg:table-cell">Target File</TableHead>
                <TableHead className="hidden w-28 sm:table-cell">Status</TableHead>
                <TableHead className="w-28 whitespace-normal text-right lg:w-40">
                  Result / Action
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredTasks.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="whitespace-normal px-3 py-8 text-center">
                    {hasFilters ? (
                      <div
                        className="flex flex-col items-center justify-center gap-2 text-muted-foreground"
                        data-testid="empty-filtered-tasks"
                      >
                        <FilterX className="size-8 text-muted-foreground/60" />
                        <p className="font-semibold text-foreground">
                          No auto-remediation tasks match your filter
                        </p>
                        <p className="text-xs">
                          Try adjusting or clearing your filters to see more.
                        </p>
                      </div>
                    ) : (
                      <div
                        className="flex flex-col items-center justify-center gap-3 py-6 text-center"
                        data-testid="empty-remediations-state"
                      >
                        <div className="flex size-8 items-center justify-center rounded-md bg-surface text-text-muted">
                          <Sparkles aria-hidden="true" className="size-4" />
                        </div>
                        <div className="space-y-1 max-w-md mx-auto">
                          <h3 className="text-lg font-bold tracking-tight text-foreground">
                            No Auto-Remediation Tasks Yet
                          </h3>
                          <p className="text-xs text-muted-foreground">
                            When security guardrail violations occur on pull requests, you can
                            trigger an AI agent to generate automated fixes and pull requests.
                          </p>
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          render={<Link href={`/dashboard/${orgSlug}/security?repoId=${repoId}`} />}
                          className="mt-2 text-xs"
                          data-testid="go-to-security-link"
                        >
                          <ShieldAlert className="size-3.5 mr-1.5 text-primary" />
                          View Security Violations
                        </Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ) : (
                filteredTasks.map((task) => {
                  const timedOut = isTaskTimedOut(task);
                  const isRetrying = retryingTaskId === task.id;
                  const timestamp = formatTaskTimestamp(task.createdAt);

                  return (
                    <TableRow
                      key={task.id}
                      className="hover:bg-muted/30 transition-colors"
                      data-testid={`remediation-row-${task.id}`}
                    >
                      {/* Date/Time */}
                      <TableCell className="hidden whitespace-normal text-caption tabular-nums text-text-muted lg:table-cell">
                        <time dateTime={task.createdAt}>{timestamp}</time>
                      </TableCell>

                      {/* Violation Rule */}
                      <TableCell className="whitespace-normal wrap-anywhere text-ui leading-normal text-text">
                        <div className="flex flex-col gap-0.5">
                          <span
                            className="font-semibold"
                            title={task.violation?.guardrailName || "Guardrail Rule"}
                          >
                            {task.violation?.guardrailName || "Guardrail Rule"}
                          </span>
                          <time
                            dateTime={task.createdAt}
                            className="text-caption tabular-nums text-text-muted lg:hidden"
                          >
                            {timestamp}
                          </time>
                          {task.violation?.filePath && (
                            <code className="text-caption wrap-anywhere text-text-muted lg:hidden">
                              {task.violation.filePath}
                            </code>
                          )}
                          <div className="sm:hidden">{renderStatusBadge(task, false)}</div>
                          {task.violation?.pullRequestNumber && (
                            <span className="text-[11px] text-muted-foreground font-mono">
                              PR #{task.violation.pullRequestNumber}
                            </span>
                          )}
                        </div>
                      </TableCell>

                      {/* Target File */}
                      <TableCell className="hidden whitespace-normal text-caption font-mono text-text-muted lg:table-cell">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <FileCode2 className="size-3.5 shrink-0 text-muted-foreground" />
                          <span
                            className="wrap-anywhere text-text font-mono"
                            title={task.violation?.filePath || ""}
                          >
                            {task.violation?.filePath || "—"}
                          </span>
                        </div>
                      </TableCell>

                      {/* Status Badge */}
                      <TableCell className="hidden sm:table-cell">
                        {renderStatusBadge(task)}
                      </TableCell>

                      {/* Result / Action Button */}
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-2">
                          {/* Committed -> View PR Button */}
                          {task.status === "committed" && task.prUrl && (
                            <Button
                              variant="outline"
                              size="sm"
                              render={
                                <a href={task.prUrl} target="_blank" rel="noopener noreferrer" />
                              }
                              className="min-h-[var(--target)] text-caption font-medium text-primary hover:text-primary hover:bg-primary/10"
                              data-testid={`view-pr-btn-${task.id}`}
                            >
                              <GitPullRequest className="size-3.5 mr-1.5" />
                              <span>View PR</span>
                              <ExternalLink className="size-3 ml-1 text-muted-foreground" />
                            </Button>
                          )}

                          {/* Failed -> Error Tooltip / Info Icon */}
                          {task.status === "failed" && (
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              {task.errorMessage && (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => setSelectedErrorTask(task)}
                                      className="size-[var(--target)] p-0 text-destructive hover:bg-destructive/10"
                                      data-testid={`error-info-btn-${task.id}`}
                                      aria-label="View error message"
                                    >
                                      <Info className="size-4" />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent side="left" className="max-w-xs text-xs">
                                    <p className="font-semibold text-destructive">
                                      Failure Reason:
                                    </p>
                                    <p className="line-clamp-3">{task.errorMessage}</p>
                                  </TooltipContent>
                                </Tooltip>
                              )}

                              {canTrigger && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => void handleRetry(task.id)}
                                  disabled={isRetrying}
                                  className="min-h-[var(--target)] text-caption"
                                  data-testid={`retry-btn-${task.id}`}
                                >
                                  {isRetrying ? (
                                    <Loader2 className="size-3.5 mr-1 animate-spin motion-reduce:animate-none" />
                                  ) : (
                                    <RotateCcw className="size-3.5 mr-1" />
                                  )}
                                  Retry
                                </Button>
                              )}
                            </div>
                          )}

                          {/* Timed Out -> Retry Button */}
                          {timedOut && canTrigger && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => void handleRetry(task.id)}
                              disabled={isRetrying}
                              className="min-h-[var(--target)] text-caption border-hairline text-warning hover:bg-tint-warning"
                              data-testid={`retry-btn-${task.id}`}
                            >
                              {isRetrying ? (
                                <Loader2 className="size-3.5 mr-1 animate-spin motion-reduce:animate-none" />
                              ) : (
                                <RotateCcw className="size-3.5 mr-1" />
                              )}
                              Retry Fix
                            </Button>
                          )}

                          {/* Generating or Pending in progress */}
                          {(task.status === "generating" || task.status === "pending") &&
                            !timedOut && (
                              <span className="flex items-center gap-1.5 whitespace-normal text-caption text-muted-foreground">
                                <Loader2 className="size-3 animate-spin motion-reduce:animate-none text-primary" />
                                Agent working...
                              </span>
                            )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        {/* Error Detail Dialog */}
        <Dialog
          open={Boolean(selectedErrorTask)}
          onOpenChange={(open) => !open && setSelectedErrorTask(null)}
        >
          <DialogContent className="sm:max-w-md" data-testid="error-detail-dialog">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-destructive">
                <AlertCircle className="size-5" />
                <span>Auto-Remediation Failure</span>
              </DialogTitle>
              <DialogDescription>
                Detailed error message reported by the background AutoFix agent.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-2 text-xs">
              <div>
                <span className="font-semibold text-foreground">Rule:</span>{" "}
                <span className="text-muted-foreground">
                  {selectedErrorTask?.violation?.guardrailName || "Guardrail Violation"}
                </span>
              </div>
              <div>
                <span className="font-semibold text-foreground">Target File:</span>{" "}
                <span className="font-mono text-muted-foreground">
                  {selectedErrorTask?.violation?.filePath || "—"}
                </span>
              </div>
              <div className="space-y-1">
                <span className="font-semibold text-foreground">Error Details:</span>
                <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 font-mono text-xs text-destructive whitespace-pre-wrap">
                  {selectedErrorTask?.errorMessage ||
                    "An unexpected agent failure occurred during auto-fix execution."}
                </div>
              </div>
            </div>
            {canTrigger && selectedErrorTask && (
              <div className="flex justify-end pt-2">
                <Button
                  size="sm"
                  onClick={() => {
                    const id = selectedErrorTask.id;
                    setSelectedErrorTask(null);
                    void handleRetry(id);
                  }}
                  className="text-xs"
                >
                  <RotateCcw className="size-3.5 mr-1.5" />
                  Retry Fix Now
                </Button>
              </div>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </TooltipProvider>
  );
}
