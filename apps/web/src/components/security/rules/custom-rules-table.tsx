"use client";

import React, { useMemo, useState, useTransition } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Code2,
  Edit2,
  FileCode,
  FilterX,
  Loader2,
  Plus,
  Search,
  Shield,
  ShieldAlert,
  Trash2,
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
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toastManager } from "@/components/ui/toast";
import type { deleteCustomRule, toggleCustomRuleActive } from "@/app/dashboard/[slug]/settings/security/rules/actions";
import { RuleBuilderDialog, type RuleBuilderDialogProps } from "./rule-builder-dialog";
import type { CustomRule, CustomRuleSeverity } from "@/db";

export interface CustomRuleActions extends Required<Pick<RuleBuilderDialogProps, "createAction" | "updateAction">> {
  deleteAction: OmitWorkspace<typeof deleteCustomRule>;
  toggleAction: OmitWorkspace<typeof toggleCustomRuleActive>;
}

type OmitWorkspace<T> = T extends (slug: string, ...args: infer Args) => infer Result
  ? (...args: Args) => Result
  : never;

export interface CustomRulesTableProps {
  initialRules: CustomRule[];
  orgSlug: string;
  canManage: boolean;
  actions?: CustomRuleActions;
}

export function RuleSeverityBadge({ severity }: { severity: CustomRuleSeverity | string }) {
  switch (severity) {
    case "critical":
      return (
        <Badge variant="error">
          <ShieldAlert className="mr-1 size-3" />
          Critical
        </Badge>
      );
    case "high":
      return (
        <Badge variant="error">
          <AlertCircle className="mr-1 size-3" />
          High
        </Badge>
      );
    case "medium":
      return (
        <Badge variant="warning">
          <AlertTriangle className="mr-1 size-3" />
          Medium
        </Badge>
      );
    case "low":
    default:
      return (
        <Badge variant="outline">
          <Shield className="mr-1 size-3" />
          Low
        </Badge>
      );
  }
}

/** Displays workspace rules and applies authorized changes through route-bound handlers. */
export function CustomRulesTable({ initialRules, canManage, actions }: CustomRulesTableProps) {
  const [rules, setRules] = useState<CustomRule[]>(initialRules);
  const [searchQuery, setSearchQuery] = useState("");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [ruleToEdit, setRuleToEdit] = useState<CustomRule | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<CustomRule | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleOpenCreate = () => {
    setRuleToEdit(null);
    setDialogOpen(true);
  };

  const handleOpenEdit = (rule: CustomRule) => {
    setRuleToEdit(rule);
    setDialogOpen(true);
  };

  const handleSaveSuccess = (savedRule: CustomRule) => {
    setRules((prev) => {
      const idx = prev.findIndex((r) => r.id === savedRule.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = savedRule;
        return next;
      }
      return [savedRule, ...prev];
    });
  };

  const handleToggleActive = (ruleId: string, currentActive: boolean) => {
    if (!canManage) {
      toastManager.add({
        title: "Permission Denied",
        description: "You need maintainer or owner role to modify rules.",
        type: "error",
      });
      return;
    }

    const nextActive = !currentActive;
    setTogglingId(ruleId);

    // Optimistic UI update
    setRules((prev) => prev.map((r) => (r.id === ruleId ? { ...r, isActive: nextActive } : r)));

    startTransition(async () => {
      try {
        const res = await actions?.toggleAction(ruleId, nextActive);
        if (res?.ok) {
          toastManager.add({
            title: "Rule Updated",
            description: `Rule is now ${nextActive ? "active" : "deactivated"}.`,
            type: "success",
          });
        } else {
          // Revert optimistic update on failure
          setRules((prev) =>
            prev.map((r) => (r.id === ruleId ? { ...r, isActive: currentActive } : r))
          );
          toastManager.add({
            title: "Update Failed",
            description: res?.error || "Could not toggle rule active state.",
            type: "error",
          });
        }
      } catch {
        setRules((prev) =>
          prev.map((r) => (r.id === ruleId ? { ...r, isActive: currentActive } : r))
        );
        toastManager.add({
          title: "Network Error",
          description: "An unexpected error occurred.",
          type: "error",
        });
      } finally {
        setTogglingId(null);
      }
    });
  };

  const handleDeleteConfirm = () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);

    startTransition(async () => {
      try {
        const res = await actions?.deleteAction(target.id);
        if (res?.ok) {
          setRules((prev) => prev.filter((r) => r.id !== target.id));
          toastManager.add({
            title: "Rule Deleted",
            description: `Rule "${target.name}" has been deleted.`,
            type: "success",
          });
        } else {
          toastManager.add({
            title: "Delete Failed",
            description: res?.error || "Could not delete rule.",
            type: "error",
          });
        }
      } catch {
        toastManager.add({
          title: "Network Error",
          description: "An unexpected error occurred.",
          type: "error",
        });
      }
    });
  };

  const filteredRules = useMemo(() => {
    return rules.filter((r) => {
      if (statusFilter === "active" && !r.isActive) return false;
      if (statusFilter === "inactive" && r.isActive) return false;
      if (severityFilter !== "all" && r.severity !== severityFilter) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesName = r.name.toLowerCase().includes(q);
        const matchesDesc = r.description.toLowerCase().includes(q);
        const matchesPattern = r.regexPattern.toLowerCase().includes(q);
        const matchesGlob = r.fileGlob.toLowerCase().includes(q);
        return matchesName || matchesDesc || matchesPattern || matchesGlob;
      }
      return true;
    });
  }, [rules, statusFilter, severityFilter, searchQuery]);

  return (
    <div className="space-y-4">
      {/* Control Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {/* Status Filter Tabs */}
          <div
            role="group"
            aria-label="Rule status"
            className="inline-flex flex-wrap rounded-(--radius-control) border border-border bg-surface p-1 text-xs tabular-nums"
          >
            <button
              type="button"
              onClick={() => setStatusFilter("all")}
              aria-pressed={statusFilter === "all"}
              className={`min-h-(--target) rounded-md px-3 py-1.5 font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background transition-colors duration-(--duration-press) motion-reduce:transition-none ${
                statusFilter === "all"
                  ? "bg-primary text-primary-foreground font-semibold forced-colors:outline-2 forced-colors:outline-[Highlight]"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              All ({rules.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("active")}
              aria-pressed={statusFilter === "active"}
              className={`min-h-(--target) rounded-md px-3 py-1.5 font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background transition-colors duration-(--duration-press) motion-reduce:transition-none ${
                statusFilter === "active"
                  ? "bg-primary text-primary-foreground font-semibold forced-colors:outline-2 forced-colors:outline-[Highlight]"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Active ({rules.filter((r) => r.isActive).length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("inactive")}
              aria-pressed={statusFilter === "inactive"}
              className={`min-h-(--target) rounded-md px-3 py-1.5 font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background transition-colors duration-(--duration-press) motion-reduce:transition-none ${
                statusFilter === "inactive"
                  ? "bg-primary text-primary-foreground font-semibold forced-colors:outline-2 forced-colors:outline-[Highlight]"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Inactive ({rules.filter((r) => !r.isActive).length})
            </button>
          </div>

          {/* Severity Select */}
          <Select value={severityFilter} onValueChange={(val) => val && setSeverityFilter(val)}>
            <SelectTrigger aria-label="Filter by severity" className="h-8 w-36 text-xs">
              <SelectValue placeholder="Severity" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Severities</SelectItem>
              <SelectItem value="critical">Critical</SelectItem>
              <SelectItem value="high">High</SelectItem>
              <SelectItem value="medium">Medium</SelectItem>
              <SelectItem value="low">Low</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-2">
          {/* Search Box */}
          <div className="relative w-full sm:w-60">
            <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search rules"
              placeholder="Search rules, regex..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-8 pl-8 text-xs"
              data-testid="rules-search-input"
            />
          </div>

          {/* New Rule Button */}
          {canManage && (
            <Button
              size="sm"
              onClick={handleOpenCreate}
              className="h-8 text-xs gap-1.5 shrink-0"
              data-testid="create-rule-btn"
            >
              <Plus className="size-3.5" />
              New Rule
            </Button>
          )}
        </div>
      </div>

      {/* Rules Table */}
      {filteredRules.length === 0 ? (
        <EmptyState
          className="rounded-(--radius-panel) border border-dashed border-border bg-surface"
          title="No custom policy rules found"
          description={
            searchQuery || severityFilter !== "all" || statusFilter !== "all"
              ? "No rules match the current filters. Try resetting your search."
              : "Define organization-wide regex policies to deterministically enforce coding standards and ban deprecated APIs."
          }
          action={
            canManage && !searchQuery && severityFilter === "all" && statusFilter === "all" ? (
              <Button size="sm" onClick={handleOpenCreate} className="mt-4 text-xs gap-1.5">
                <Plus className="size-3.5" />
                Create First Rule
              </Button>
            ) : (
              (searchQuery || severityFilter !== "all" || statusFilter !== "all") && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearchQuery("");
                    setSeverityFilter("all");
                    setStatusFilter("all");
                  }}
                  className="mt-4 text-xs gap-1.5"
                >
                  <FilterX className="size-3.5" />
                  Reset Filters
                </Button>
              )
            )
          }
        />
      ) : (
        <div className="min-w-0 rounded-(--radius-panel) border border-hairline bg-bg">
          <Table
            aria-label="Custom security rules"
            className="min-w-[40rem] table-fixed"
            render={
              <div
                role="region"
                aria-label="Scrollable custom security rules table"
                tabIndex={0}
                className="rounded-(--radius-panel) focus-visible:ring-2 focus-visible:ring-ring"
              />
            }
          >
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-[24%]">Rule Name</TableHead>
                <TableHead>Regex Pattern & File Glob</TableHead>
                <TableHead className="w-24">Severity</TableHead>
                <TableHead className="w-20 text-center">Status</TableHead>
                {canManage && <TableHead className="text-right w-24">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredRules.map((rule) => (
                <TableRow key={rule.id}>
                  {/* Name & Description */}
                  <TableCell className="align-top whitespace-normal leading-normal wrap-anywhere">
                    <div className="font-semibold text-sm text-foreground">{rule.name}</div>
                    <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">
                      {rule.description}
                    </p>
                  </TableCell>

                  {/* Regex Pattern & Glob */}
                  <TableCell className="align-top whitespace-normal font-mono text-xs leading-normal wrap-anywhere">
                    <div className="flex items-center gap-1.5">
                      <Code2 className="size-3.5 text-muted-foreground shrink-0" />
                      <code className="min-w-0 rounded bg-background px-1.5 py-0.5 text-foreground">
                        {rule.regexPattern}
                      </code>
                    </div>
                    <div className="flex items-center gap-1.5 mt-1 text-[11px] text-muted-foreground">
                      <FileCode className="size-3 shrink-0" />
                      <span>
                        Target Glob: <code>{rule.fileGlob}</code>
                      </span>
                    </div>
                  </TableCell>

                  {/* Severity */}
                  <TableCell className="align-top">
                    <RuleSeverityBadge severity={rule.severity} />
                  </TableCell>

                  {/* Status Toggle */}
                  <TableCell className="align-top text-center">
                    <div className="flex flex-col items-center gap-1">
                      <Switch
                        aria-label={`Enable ${rule.name}`}
                        checked={rule.isActive}
                        onCheckedChange={() => handleToggleActive(rule.id, rule.isActive)}
                        disabled={!canManage || togglingId === rule.id}
                        data-testid={`toggle-rule-${rule.id}`}
                      />
                      <span className="text-meta text-muted-foreground">
                        {rule.isActive ? "Active" : "Disabled"}
                      </span>
                    </div>
                  </TableCell>

                  {/* Actions */}
                  {canManage && (
                    <TableCell className="align-top text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="min-h-(--target) min-w-(--target)"
                          onClick={() => handleOpenEdit(rule)}
                          title="Edit Rule"
                          aria-label={`Edit ${rule.name}`}
                          data-testid={`edit-rule-${rule.id}`}
                        >
                          <Edit2 className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="min-h-(--target) min-w-(--target) text-destructive hover:text-destructive hover:bg-destructive/10"
                          onClick={() => setDeleteTarget(rule)}
                          title="Delete Rule"
                          aria-label={`Delete ${rule.name}`}
                          data-testid={`delete-rule-${rule.id}`}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Rule Builder Dialog Modal */}
      <RuleBuilderDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        createAction={actions?.createAction}
        updateAction={actions?.updateAction}
        ruleToEdit={ruleToEdit}
        onSuccess={handleSaveSuccess}
      />

      {/* Delete Confirmation Alert Dialog */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Custom Security Rule?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete the rule &ldquo;{deleteTarget?.name}&rdquo;? Pushed
              code and pull requests will no longer be evaluated against this pattern.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConfirm}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={isPending}
              data-testid="confirm-delete-rule-btn"
            >
              {isPending ? (
                <>
                  <Loader2 className="mr-1.5 size-3.5 animate-spin motion-reduce:animate-none" />
                  Deleting...
                </>
              ) : (
                "Delete Rule"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
