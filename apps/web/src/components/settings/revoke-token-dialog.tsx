"use client";

import { useState } from "react";
import { AlertTriangle, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toastManager } from "@/components/ui/toast";
import type { PersonalAccessTokenResponse } from "@/lib/validations/token";

export interface RevokeTokenDialogProps {
  token: PersonalAccessTokenResponse | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRevoked: (tokenId: string) => void;
}

/**
 * Standalone Revoke Confirmation Content for testing and direct rendering.
 */
export function RevokeTokenContent({
  token,
  onConfirm,
  onCancel,
  isRevoking = false,
}: {
  token: PersonalAccessTokenResponse | null;
  onConfirm: () => Promise<void> | void;
  onCancel: () => void;
  isRevoking?: boolean;
}) {
  return (
    <div className="space-y-4" data-testid="revoke-token-content">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 text-destructive font-semibold">
          <AlertTriangle className="size-5 text-destructive" />
          <span>Revoke Personal Access Token</span>
        </DialogTitle>
        <DialogDescription className="space-y-2 pt-1 text-sm text-muted-foreground">
          <span>
            Are you sure you want to revoke the token{" "}
            <strong className="font-semibold text-foreground" data-testid="revoke-token-name-label">
              &ldquo;{token?.name}&rdquo;
            </strong>
            ?
          </span>
          <span className="block text-destructive font-medium pt-1">
            Any scripts, CLI tools, or external integrations using this token will instantly break.
          </span>
        </DialogDescription>
      </DialogHeader>

      <DialogFooter className="gap-2 sm:gap-0 pt-2">
        <Button
          type="button"
          variant="outline"
          disabled={isRevoking}
          onClick={onCancel}
          data-testid="cancel-revoke-token-button"
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="destructive"
          loading={isRevoking}
          disabled={isRevoking}
          onClick={onConfirm}
          data-testid="confirm-revoke-token-button"
          className="gap-1.5"
        >
          <Trash2 className="size-3.5" />
          <span>Revoke Token</span>
        </Button>
      </DialogFooter>
    </div>
  );
}

export function RevokeTokenDialog({
  token,
  open,
  onOpenChange,
  onRevoked,
}: RevokeTokenDialogProps) {
  const [isRevoking, setIsRevoking] = useState(false);

  const handleRevoke = async () => {
    if (!token) return;
    setIsRevoking(true);

    try {
      const response = await fetch(`/api/user/tokens/${token.id}`, {
        method: "DELETE",
      });

      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
      };

      if (!response.ok || !data.success) {
        const errorMsg = data.error || "Failed to revoke personal access token.";
        toastManager.add({
          title: "Revocation Failed",
          description: errorMsg,
          type: "error",
        });
        setIsRevoking(false);
        return;
      }

      onRevoked(token.id);
      toastManager.add({
        title: "Token Revoked",
        description: `Personal access token "${token.name}" was revoked successfully.`,
        type: "success",
      });

      setIsRevoking(false);
      onOpenChange(false);
    } catch {
      toastManager.add({
        title: "Network Error",
        description: "Could not connect to token service to revoke token.",
        type: "error",
      });
      setIsRevoking(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="revoke-token-dialog-content">
        <RevokeTokenContent
          token={token}
          onConfirm={handleRevoke}
          onCancel={() => onOpenChange(false)}
          isRevoking={isRevoking}
        />
      </DialogContent>
    </Dialog>
  );
}
