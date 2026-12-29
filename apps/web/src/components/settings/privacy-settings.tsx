"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileJson,
  Loader2,
  Shield,
  Trash2,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface PrivacySettingsUser {
  id: string;
  email: string;
  githubUsername: string;
}

interface PrivacySettingsProps {
  user: PrivacySettingsUser;
}

export function PrivacySettings({ user }: PrivacySettingsProps) {
  // Export State
  const [isExporting, setIsExporting] = useState(false);
  const [exportSuccess, setExportSuccess] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // Deletion Dialog & Submission State
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [confirmInput, setConfirmInput] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [deletionError, setDeletionError] = useState<string | null>(null);

  const isConfirmationValid =
    confirmInput.trim().toUpperCase() === "DELETE" ||
    confirmInput.trim().toLowerCase() === user.email.toLowerCase();

  const handleRequestExport = async () => {
    setIsExporting(true);
    setExportError(null);
    setExportSuccess(false);

    try {
      const res = await fetch("/api/user/privacy/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || data.details || "Failed to request data export");
      }

      setExportSuccess(true);
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : "Failed to request data export";
      setExportError(errorMsg);
    } finally {
      setIsExporting(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!isConfirmationValid) return;

    setIsDeleting(true);
    setDeletionError(null);

    try {
      const res = await fetch("/api/user/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || data.details || "Failed to delete account");
      }

      setIsDeleteDialogOpen(false);
      // Redirect to public marketing homepage upon permanent account deletion
      window.location.href = "/";
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : "Failed to delete account";
      setDeletionError(errorMsg);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6" data-testid="privacy-settings-container">
      {/* 1. Data Portability & Export Section */}
      <Card className="border-border/60 shadow-sm" data-testid="card-data-export">
        <CardHeader>
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-primary/10 p-2 text-primary">
              <Download className="size-5" />
            </div>
            <div>
              <CardTitle className="text-lg font-semibold">Export Your Platform Data</CardTitle>
              <CardDescription className="text-sm text-muted-foreground">
                In compliance with GDPR (Article 20) and CCPA, export a complete archive of your
                personal DevOrbyx metadata.
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Your export file will include your developer profile, notification history, audit trail
            records, chat sessions, user feedback submissions, and active token metadata formatted
            as machine-readable{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 text-xs">export.json</code>.
          </p>

          <div className="flex items-center gap-3 rounded-lg border border-border/60 bg-muted/40 p-3 text-xs text-muted-foreground">
            <Shield className="size-4 shrink-0 text-primary" />
            <span>
              Export files are uploaded to private, encrypted cloud storage. You will receive a
              secure pre-signed download link expiring in <strong>24 hours</strong>.
            </span>
          </div>

          {exportSuccess && (
            <Alert className="border-emerald-500/30 bg-emerald-500/10 text-emerald-900 dark:text-emerald-300">
              <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
              <AlertTitle className="font-semibold text-emerald-800 dark:text-emerald-300">
                Data Export Initiated
              </AlertTitle>
              <AlertDescription className="text-xs text-emerald-700 dark:text-emerald-400">
                Your data export is processing in the background. A download link will be delivered
                to <strong>{user.email}</strong> and to your in-app notifications once ready.
              </AlertDescription>
            </Alert>
          )}

          {exportError && (
            <Alert variant="destructive">
              <AlertTriangle className="size-4" />
              <AlertTitle>Export Request Failed</AlertTitle>
              <AlertDescription className="text-xs">{exportError}</AlertDescription>
            </Alert>
          )}
        </CardContent>

        <CardFooter className="border-t border-border/60 bg-muted/20 px-6 py-4">
          <Button
            onClick={handleRequestExport}
            disabled={isExporting}
            className="gap-2"
            data-testid="btn-request-export"
          >
            {isExporting ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                <span>Processing Export...</span>
              </>
            ) : (
              <>
                <FileJson className="size-4" />
                <span>Request Data Export</span>
              </>
            )}
          </Button>
        </CardFooter>
      </Card>

      {/* 2. Danger Zone — Permanent Account Deletion */}
      <Card
        className="border-destructive/30 bg-destructive/5 shadow-sm"
        data-testid="card-danger-zone"
      >
        <CardHeader>
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-destructive/10 p-2 text-destructive">
              <AlertTriangle className="size-5" />
            </div>
            <div>
              <CardTitle className="text-lg font-semibold text-destructive">
                Danger Zone: Delete Account
              </CardTitle>
              <CardDescription className="text-sm text-destructive/80">
                Exercise your "Right to be Forgotten" (GDPR Article 17) by permanently erasing your
                DevOrbyx account.
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          <p className="text-sm text-foreground/80">
            Permanently deletes your user profile, active sessions, personal access tokens, chat
            history, and notification records.
          </p>

          <div className="rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-xs text-destructive">
            <p className="font-medium">Before deleting your account:</p>
            <ul className="mt-1 list-disc list-inside space-y-1">
              <li>
                If you are the <strong>sole owner</strong> of an organization, you must first
                transfer ownership to another team member or delete the organization.
              </li>
              <li>
                Any active Stripe subscriptions associated with your account will be cancelled
                automatically.
              </li>
              <li>This action is immediate and cannot be undone.</li>
            </ul>
          </div>
        </CardContent>

        <CardFooter className="border-t border-destructive/20 bg-destructive/10 px-6 py-4">
          <Button
            variant="destructive"
            onClick={() => {
              setConfirmInput("");
              setDeletionError(null);
              setIsDeleteDialogOpen(true);
            }}
            className="gap-2"
            data-testid="btn-open-delete-dialog"
          >
            <Trash2 className="size-4" />
            <span>Delete Account</span>
          </Button>
        </CardFooter>
      </Card>

      {/* Confirmation Dialog */}
      <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <DialogContent className="max-w-md" data-testid="dialog-delete-account">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive font-semibold">
              <AlertTriangle className="size-5 text-destructive" />
              <span>Confirm Permanent Deletion</span>
            </DialogTitle>
            <DialogDescription className="space-y-2 pt-1 text-sm text-muted-foreground">
              Are you absolutely sure you want to permanently delete your DevOrbyx account?
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="rounded-md border border-destructive/20 bg-destructive/10 p-3 text-xs text-destructive">
              <strong>Warning:</strong> All personal access tokens, chat sessions, preferences, and
              account credentials will be wiped immediately from our servers.
            </div>

            {deletionError && (
              <Alert variant="destructive" data-testid="deletion-error-alert">
                <AlertTriangle className="size-4" />
                <AlertTitle>Deletion Blocked</AlertTitle>
                <AlertDescription className="text-xs">{deletionError}</AlertDescription>
              </Alert>
            )}

            <div className="space-y-2">
              <Label htmlFor="delete-confirm-input" className="text-xs font-medium">
                To confirm, type <strong className="text-foreground">DELETE</strong> or your email{" "}
                <strong className="text-foreground">{user.email}</strong> below:
              </Label>
              <Input
                id="delete-confirm-input"
                value={confirmInput}
                onChange={(e) => setConfirmInput(e.target.value)}
                placeholder="Type DELETE or your email"
                className="text-sm font-mono"
                data-testid="input-confirm-delete"
                autoComplete="off"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button
              variant="outline"
              onClick={() => setIsDeleteDialogOpen(false)}
              disabled={isDeleting}
              data-testid="btn-cancel-delete"
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleDeleteAccount}
              disabled={!isConfirmationValid || isDeleting}
              className="gap-2"
              data-testid="btn-confirm-delete-account"
            >
              {isDeleting ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  <span>Deleting Account...</span>
                </>
              ) : (
                <>
                  <Trash2 className="size-4" />
                  <span>Permanently Delete Account</span>
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
