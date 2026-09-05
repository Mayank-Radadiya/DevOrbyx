"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Database, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import type { OrgRole } from "@/db";

export interface DataFootprint {
  repoCount: number;
  embeddingRows: number;
  codeEmbeddingRows: number;
  totalEmbeddingRows: number;
  eventLogRows: number;
  storageBytes: number;
  storageMB: number;
}

export interface DataRetentionPanelProps {
  orgId: string;
  orgSlug: string;
  currentUserRole: OrgRole;
  initialFootprint: DataFootprint;
  /** Test hook: render the confirmation dialog open on first paint. */
  defaultDialogOpen?: boolean;
}

export const DATA_RETENTION_POLICY_TEXT = "Embeddings and clones deleted within 24h of disconnect";

export function DataRetentionPanel({
  orgId,
  orgSlug,
  currentUserRole,
  initialFootprint,
  defaultDialogOpen = false,
}: DataRetentionPanelProps) {
  const router = useRouter();
  const [dialogOpen, setDialogOpen] = useState(defaultDialogOpen);
  const [confirmText, setConfirmText] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);

  const isOwner = currentUserRole === "owner";
  const confirmed = confirmText === orgSlug;

  async function handleDelete() {
    if (!confirmed || isDeleting) return;
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/orgs/${orgId}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || "Failed to delete organization data");
      }
      toastManager.add({
        title: "Data purge started",
        description: "All organization data is scheduled for deletion.",
        type: "success",
      });
      router.push("/dashboard");
    } catch (error) {
      toastManager.add({
        title: "Deletion failed",
        description: error instanceof Error ? error.message : "Please try again.",
        type: "error",
      });
      setIsDeleting(false);
    }
  }

  return (
    <Card className="border-border/80 shadow-sm">
      <CardHeader className="pb-4">
        <div className="flex items-center gap-2">
          <Database className="size-5 text-primary" />
          <CardTitle className="text-lg font-semibold">Data &amp; Retention</CardTitle>
        </div>
        <CardDescription>{DATA_RETENTION_POLICY_TEXT}.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-6 text-sm">
          <div>
            <p className="text-muted-foreground text-xs">Repositories indexed</p>
            <p className="text-lg font-semibold">
              {initialFootprint.repoCount} {initialFootprint.repoCount === 1 ? "repo" : "repos"}{" "}
              indexed
            </p>
          </div>
          <div>
            <p className="text-muted-foreground text-xs">Approximate storage used</p>
            <p className="text-lg font-semibold">{initialFootprint.storageMB} MB used</p>
          </div>
        </div>

        {isOwner && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4">
            <p className="text-sm font-semibold text-destructive">Danger zone</p>
            <p className="text-muted-foreground mt-1 text-xs">
              Permanently purge every repository, embedding, and event log for this organization.
              This cannot be undone.
            </p>
            <Button
              variant="destructive"
              className="mt-3"
              onClick={() => {
                setConfirmText("");
                setDialogOpen(true);
              }}
            >
              <Trash2 className="mr-1.5 size-4" />
              Delete all data
            </Button>
          </div>
        )}

        <AlertDialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete all organization data?</AlertDialogTitle>
              <AlertDialogDescription>
                This permanently deletes every repository, embedding, and event log for{" "}
                <span className="font-mono font-semibold">{orgSlug}</span>. This cannot be undone.
                Type <span className="font-mono font-semibold">{orgSlug}</span> to confirm.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <Input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={orgSlug}
              aria-label="Organization slug confirmation"
              className="font-mono"
            />
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={!confirmed || isDeleting}
                onClick={(e) => {
                  e.preventDefault();
                  void handleDelete();
                }}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {isDeleting ? "Deleting…" : "Delete all data"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}
