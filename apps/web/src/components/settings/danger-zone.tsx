"use client";

import * as React from "react";
import { AlertTriangle, Trash2, Loader2 } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

export interface DangerZoneProps {
  orgId: string;
  orgSlug: string;
  currentUserRole: string;
  onDeleted?: () => void;
}

export function DangerZone({
  orgId,
  orgSlug,
  currentUserRole,
  onDeleted,
}: DangerZoneProps): React.ReactElement | null {
  const [isOpen, setIsOpen] = React.useState(false);
  const [confirmSlug, setConfirmSlug] = React.useState("");
  const [isDeleting, setIsDeleting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Strictly visible only to users with the 'owner' role (Governance/Security constraint)
  if (currentUserRole !== "owner") {
    return null;
  }

  const isConfirmationMatched = confirmSlug.trim() === orgSlug.trim();

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open);
    if (!open) {
      setConfirmSlug("");
      setError(null);
      setIsDeleting(false);
    }
  };

  const handleDelete = async () => {
    if (!isConfirmationMatched || isDeleting) return;

    setIsDeleting(true);
    setError(null);

    try {
      const res = await fetch(`/api/orgs/${orgId}`, {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
        },
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(data?.error || "Failed to delete organization. Please retry.");
        setIsDeleting(false);
        return;
      }

      if (onDeleted) {
        onDeleted();
      }

      // Clear sessions and redirect to onboarding screen
      window.location.href = data?.redirectTo || "/onboarding";
    } catch (err: unknown) {
      const e = err as { message?: string };
      setError(e?.message || "An unexpected network error occurred.");
      setIsDeleting(false);
    }
  };

  return (
    <>
      <Card
        className="border-destructive/40 bg-destructive/5 shadow-xs transition-all"
        data-testid="danger-zone-section"
      >
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="size-5" />
            <CardTitle className="text-lg font-bold">Danger Zone</CardTitle>
          </div>
          <CardDescription className="text-destructive/80">
            Permanently delete this organization, code embeddings, agent run history, Slack
            integrations, and active billing subscriptions.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-2">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs text-muted-foreground max-w-xl">
              This action initiates an automated GDPR/CCPA right-to-be-forgotten erasure. All
              proprietary code embeddings and agent run history will be completely and permanently
              wiped from DevOrbyx servers.
            </div>
            <Button
              type="button"
              variant="destructive"
              className="self-start sm:self-auto font-semibold"
              onClick={() => setIsOpen(true)}
              data-testid="delete-org-button"
            >
              <Trash2 className="size-4 mr-1.5" />
              <span>Delete Organization</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Confirmation Modal */}
      <Dialog open={isOpen} onOpenChange={handleOpenChange}>
        <DialogContent className="sm:max-w-md border-destructive/30" data-testid="delete-org-modal">
          <DialogHeader>
            <div className="flex items-center gap-2 text-destructive pb-1">
              <AlertTriangle className="size-5" />
              <DialogTitle className="text-lg font-bold text-destructive">
                Delete Organization
              </DialogTitle>
            </div>
            <DialogDescription className="text-sm text-muted-foreground space-y-2">
              <span>
                Are you absolutely sure you want to permanently delete{" "}
                <strong className="font-semibold text-foreground">{orgSlug}</strong>?
              </span>
              <span className="block text-destructive font-medium">
                This action is irreversible. All vector embeddings, agent runs, repositories, Slack
                connections, and active Stripe subscriptions will be wiped.
              </span>
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <label
              htmlFor="confirm-slug-input"
              className="text-xs font-medium text-muted-foreground block"
            >
              Please type <strong className="font-mono text-foreground">{orgSlug}</strong> to
              confirm:
            </label>
            <Input
              id="confirm-slug-input"
              type="text"
              placeholder={orgSlug}
              value={confirmSlug}
              onChange={(e) => setConfirmSlug(e.target.value)}
              disabled={isDeleting}
              autoComplete="off"
              data-testid="confirm-org-slug-input"
            />
            {error && (
              <p
                className="text-xs font-semibold text-destructive pt-1"
                data-testid="delete-org-error-message"
              >
                {error}
              </p>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={isDeleting}
              data-testid="cancel-delete-org-button"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleDelete}
              disabled={!isConfirmationMatched || isDeleting}
              data-testid="confirm-delete-org-button"
            >
              {isDeleting ? (
                <>
                  <Loader2 className="size-4 mr-2 animate-spin" />
                  <span>Deleting...</span>
                </>
              ) : (
                <span>Permanently Delete Organization</span>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
