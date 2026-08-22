"use client";

import { useState } from "react";
import {
  ShieldAlert,
  AlertTriangle,
  Info,
  Globe,
  GitBranch,
  Pencil,
  Trash2,
  AlertCircle,
  Clock,
  Sparkles,
} from "lucide-react";
import type { GuardrailWithRepo, GuardrailSeverity } from "@/lib/validations/guardrail";
import type { OrgRole } from "@/lib/validations/org";
import { Card, CardHeader, CardContent, CardFooter } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogPortal,
  AlertDialogBackdrop,
  AlertDialogViewport,
  AlertDialogPopup,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogClose,
} from "@/components/ui/alert-dialog";
import { toastManager } from "@/components/ui/toast";

export interface GuardrailCardProps {
  guardrail: GuardrailWithRepo;
  orgId: string;
  currentUserRole: OrgRole;
  onEdit: (guardrail: GuardrailWithRepo) => void;
  onDelete: (guardrailId: string) => void;
  onToggleActive?: (guardrailId: string, newActiveState: boolean) => void;
}

export function GuardrailCard({
  guardrail,
  orgId,
  currentUserRole,
  onEdit,
  onDelete,
  onToggleActive,
}: GuardrailCardProps) {
  const [isActive, setIsActive] = useState<boolean>(guardrail.isActive);
  const [isToggling, setIsToggling] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const canManage = currentUserRole === "owner" || currentUserRole === "maintainer";

  // Check if repo was deleted or deactivated
  const isRepoDisconnected = Boolean(
    guardrail.repoId && (!guardrail.repo || guardrail.repo.isActive === false)
  );

  const handleToggle = async (nextChecked: boolean) => {
    if (!canManage || isToggling) return;

    const previousState = isActive;
    // Optimistic update
    setIsActive(nextChecked);
    setIsToggling(true);

    try {
      const res = await fetch(`/api/orgs/${orgId}/guardrails/${guardrail.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: nextChecked }),
      });

      const data = await res.json();
      if (!res.ok) {
        // Rollback
        setIsActive(previousState);
        toastManager.add({
          title: "Status update failed",
          description: data.error || "Could not update guardrail status.",
          type: "error",
        });
        return;
      }

      onToggleActive?.(guardrail.id, nextChecked);
      toastManager.add({
        title: nextChecked ? "Guardrail Activated" : "Guardrail Deactivated",
        description: `"${guardrail.name}" is now ${nextChecked ? "active" : "inactive"}.`,
        type: "success",
      });
    } catch {
      setIsActive(previousState);
      toastManager.add({
        title: "Network error",
        description: "Failed to update guardrail status due to network error.",
        type: "error",
      });
    } finally {
      setIsToggling(false);
    }
  };

  const handleDelete = async () => {
    if (!canManage || isDeleting) return;

    setIsDeleting(true);
    try {
      const res = await fetch(`/api/orgs/${orgId}/guardrails/${guardrail.id}`, {
        method: "DELETE",
      });

      const data = await res.json();
      if (!res.ok) {
        toastManager.add({
          title: "Deletion failed",
          description: data.error || "Could not delete guardrail.",
          type: "error",
        });
        return;
      }

      toastManager.add({
        title: "Guardrail Deleted",
        description: `"${guardrail.name}" was permanently removed.`,
        type: "success",
      });

      setShowDeleteDialog(false);
      onDelete(guardrail.id);
    } catch {
      toastManager.add({
        title: "Network error",
        description: "Failed to delete guardrail due to network error.",
        type: "error",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const getSeverityBadge = (severity: GuardrailSeverity) => {
    switch (severity) {
      case "strict":
        return (
          <Badge
            data-testid={`severity-badge-${guardrail.id}`}
            variant="destructive"
            className="gap-1 font-medium bg-red-500/15 text-red-400 border-red-500/30 hover:bg-red-500/20"
          >
            <ShieldAlert className="size-3 text-red-400" />
            <span className="capitalize">Strict (Blocker)</span>
          </Badge>
        );
      case "warning":
        return (
          <Badge
            data-testid={`severity-badge-${guardrail.id}`}
            variant="outline"
            className="gap-1 font-medium bg-amber-500/15 text-amber-500 border-amber-500/30 hover:bg-amber-500/20"
          >
            <AlertTriangle className="size-3 text-amber-500" />
            <span className="capitalize">Warning</span>
          </Badge>
        );
      case "info":
        return (
          <Badge
            data-testid={`severity-badge-${guardrail.id}`}
            variant="outline"
            className="gap-1 font-medium bg-blue-500/15 text-blue-400 border-blue-500/30 hover:bg-blue-500/20"
          >
            <Info className="size-3 text-blue-400" />
            <span className="capitalize">Info</span>
          </Badge>
        );
    }
  };

  return (
    <>
      <Card
        data-testid={`guardrail-card-${guardrail.id}`}
        className={`group relative overflow-hidden transition-all duration-200 border-border/80 hover:border-border hover:shadow-md ${
          !isActive ? "opacity-75 bg-muted/20 border-dashed" : "bg-card shadow-xs"
        }`}
      >
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
            {/* Rule title & Tags */}
            <div className="space-y-1.5 flex-1 min-w-0 pr-2">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-semibold text-base text-foreground tracking-tight truncate max-w-full">
                  {guardrail.name}
                </h3>

                {/* Scope Badge */}
                {guardrail.repo ? (
                  <Badge
                    data-testid={`scope-badge-${guardrail.id}`}
                    variant="outline"
                    className="gap-1 font-normal font-mono text-[11px] text-muted-foreground border-border/80"
                  >
                    <GitBranch className="size-3 text-primary/80" />
                    <span>{guardrail.repo.fullName}</span>
                  </Badge>
                ) : (
                  <Badge
                    data-testid={`scope-badge-${guardrail.id}`}
                    variant="secondary"
                    className="gap-1 font-normal text-[11px] bg-secondary/70 text-secondary-foreground"
                  >
                    <Globe className="size-3 text-muted-foreground" />
                    <span>Global (All Repos)</span>
                  </Badge>
                )}

                {/* Disconnected repo warning */}
                {isRepoDisconnected && (
                  <Badge
                    data-testid={`disconnected-badge-${guardrail.id}`}
                    variant="outline"
                    className="gap-1 font-normal text-[11px] bg-amber-500/10 text-amber-500 border-amber-500/30"
                    title="This repository is disconnected or deactivated."
                  >
                    <AlertCircle className="size-3" />
                    <span>Disconnected Repo</span>
                  </Badge>
                )}
              </div>

              {/* Severity & AI instruction tag */}
              <div className="flex items-center gap-2">
                {getSeverityBadge(guardrail.severity)}
                <span className="flex items-center gap-1 text-[11px] text-muted-foreground font-medium">
                  <Sparkles className="size-3 text-primary/70" />
                  <span>AI Review Rule</span>
                </span>
              </div>
            </div>

            {/* Switch Toggle */}
            <div className="flex items-center gap-2.5 shrink-0 self-start sm:self-center">
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground font-medium select-none">
                  {isActive ? "Active" : "Disabled"}
                </span>
                <Switch
                  data-testid={`guardrail-switch-${guardrail.id}`}
                  checked={isActive}
                  onCheckedChange={handleToggle}
                  disabled={!canManage || isToggling}
                  aria-label={`Toggle active state for ${guardrail.name}`}
                />
              </div>
            </div>
          </div>
        </CardHeader>

        {/* AI Instruction Text Container */}
        <CardContent className="pb-3">
          <div className="rounded-lg border border-border/60 bg-muted/40 p-3.5 text-sm text-foreground/90 font-mono text-xs leading-relaxed whitespace-pre-wrap select-text">
            {guardrail.description}
          </div>
        </CardContent>

        {/* Footer info & Management Controls */}
        <CardFooter className="flex items-center justify-between border-t border-border/50 pt-3 text-xs text-muted-foreground">
          <div className="flex items-center gap-1 text-muted-foreground">
            <Clock className="size-3.5" />
            <span>
              Updated{" "}
              {new Date(guardrail.updatedAt || guardrail.createdAt).toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
                year: "numeric",
              })}
            </span>
          </div>

          {canManage && (
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                data-testid={`edit-guardrail-button-${guardrail.id}`}
                onClick={() => onEdit(guardrail)}
                className="h-8 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground"
              >
                <Pencil className="size-3.5" />
                <span>Edit</span>
              </Button>

              <Button
                variant="ghost"
                size="sm"
                data-testid={`delete-guardrail-button-${guardrail.id}`}
                onClick={() => setShowDeleteDialog(true)}
                className="h-8 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10"
              >
                <Trash2 className="size-3.5" />
                <span>Delete</span>
              </Button>
            </div>
          )}
        </CardFooter>
      </Card>

      {/* Delete Confirmation Alert Dialog */}
      {showDeleteDialog && (
        <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
          <AlertDialogPortal>
            <AlertDialogBackdrop />
            <AlertDialogViewport>
              <AlertDialogPopup className="max-w-md">
                <AlertDialogHeader>
                  <AlertDialogTitle className="flex items-center gap-2 text-destructive">
                    <Trash2 className="size-5" />
                    Delete Guardrail
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    Are you sure you want to delete the guardrail rule{" "}
                    <strong className="text-foreground">"{guardrail.name}"</strong>?
                    <span className="block mt-2">
                      The AI Project Brain will immediately stop enforcing this standard during PR
                      reviews and issue triage. This action cannot be undone.
                    </span>
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="gap-2 sm:gap-0">
                  <AlertDialogClose
                    render={
                      <Button
                        variant="outline"
                        disabled={isDeleting}
                        onClick={() => setShowDeleteDialog(false)}
                      />
                    }
                  >
                    Cancel
                  </AlertDialogClose>
                  <Button
                    variant="destructive"
                    data-testid="confirm-delete-guardrail-button"
                    loading={isDeleting}
                    disabled={isDeleting}
                    onClick={handleDelete}
                    className="font-medium"
                  >
                    Delete Rule
                  </Button>
                </AlertDialogFooter>
              </AlertDialogPopup>
            </AlertDialogViewport>
          </AlertDialogPortal>
        </AlertDialog>
      )}
    </>
  );
}
