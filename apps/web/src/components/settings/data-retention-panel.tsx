"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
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

/** Shows retention policy, indexed data, and the owner-only purge confirmation. */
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

  const [deleteError, setDeleteError] = useState<string | null>(null);

  const isOwner = currentUserRole === "owner";
  const confirmed = confirmText === orgSlug;

  async function handleDelete() {
    if (!confirmed || isDeleting) return;
    setIsDeleting(true);
    setDeleteError(null);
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
      const message = error instanceof Error ? error.message : "Please try again.";
      setDeleteError(message);
      toastManager.add({
        title: "Deletion failed",
        description: message,
        type: "error",
      });
      setIsDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <section aria-labelledby="data-footprint" className="space-y-3">
        <h2 id="data-footprint" className="text-section font-medium tracking-tight">
          Data footprint
        </h2>
        <p className="max-w-prose text-sm text-muted-foreground">{DATA_RETENTION_POLICY_TEXT}.</p>
        <dl className="grid gap-x-8 gap-y-4 rounded-(--radius-panel) border border-hairline bg-panel p-4 sm:grid-cols-2">
          <div className="min-w-0">
            <dt className="text-sm text-muted-foreground">Repositories indexed</dt>
            <dd className="text-section font-medium tracking-tight tabular-nums wrap-anywhere">
              {initialFootprint.repoCount} {initialFootprint.repoCount === 1 ? "repo" : "repos"}{" "}
              indexed
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-sm text-muted-foreground">Approximate storage used</dt>
            <dd className="text-section font-medium tracking-tight tabular-nums wrap-anywhere">
              {initialFootprint.storageMB} MB used
            </dd>
          </div>
        </dl>
        {initialFootprint.storageBytes === 0 && initialFootprint.repoCount === 0 && (
          <p className="text-sm text-muted-foreground">
            Usage will appear here after repositories are indexed.
          </p>
        )}
      </section>

      <AlertDialog open={dialogOpen} onOpenChange={setDialogOpen}>
        {isOwner && (
          <section
            aria-labelledby="data-danger-zone"
            className="min-w-0 space-y-3 rounded-(--radius-panel) border border-hairline bg-tint-danger p-4 sm:p-6"
          >
            <h2 id="data-danger-zone" className="text-section font-medium tracking-tight text-danger">
              Danger zone
            </h2>
            <p className="max-w-prose text-sm text-muted-foreground">
              Permanently purge every repository, embedding, and event log for this organization.
              This cannot be undone.
            </p>
            <AlertDialogTrigger
              render={<Button variant="destructive-outline" />}
              onClick={() => {
                setConfirmText("");
                setDeleteError(null);
              }}
            >
              <Trash2 aria-hidden="true" className="size-4" />
              Delete all data
            </AlertDialogTrigger>
          </section>
        )}
        <AlertDialogContent className="motion-reduce:transition-none">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete all organization data?</AlertDialogTitle>
            <AlertDialogDescription className="wrap-anywhere">
              This permanently deletes every repository, embedding, and event log for{" "}
              <span className="font-mono font-semibold">{orgSlug}</span>. This cannot be undone.
              Type <span className="font-mono font-semibold">{orgSlug}</span> to confirm.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3 px-6 pb-4">
            <Input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={orgSlug}
              aria-label="Organization slug confirmation"
              className="font-mono"
            />
            {deleteError && (
              <Alert variant="destructive" className="wrap-anywhere">
                <AlertDescription>{deleteError}</AlertDescription>
              </Alert>
            )}
          </div>
          <AlertDialogFooter className="border-hairline">
            <AlertDialogCancel render={<Button variant="outline" disabled={isDeleting} />}>
              Cancel
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={!confirmed || isDeleting}
              onClick={handleDelete}
            >
              {isDeleting ? "Deleting…" : "Delete all data"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
