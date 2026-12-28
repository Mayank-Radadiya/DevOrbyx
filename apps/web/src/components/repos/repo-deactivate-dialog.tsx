import { useRef } from "react";
import {
  AlertDialog,
  AlertDialogPopup,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogClose,
} from "@/components/ui/alert-dialog";
import type { Repo } from "@/db";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Confirms deactivation of the selected repository. */
export function RepoDeactivateDialog({
  deactivatingRepo,
  isDeactivating,
  onDismiss,
  handleDeactivateRepo,
}: {
  deactivatingRepo: Repo;
  isDeactivating: boolean;
  onDismiss: () => void;
  handleDeactivateRepo: () => Promise<void>;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <AlertDialog open onOpenChange={(open) => !open && onDismiss()}>
      <AlertDialogPopup
        bottomStickOnMobile={false}
        initialFocus={cancelRef}
        finalFocus
        className="max-h-[calc(100dvh-2rem)] max-w-md overflow-y-auto border-border"
        data-testid="deactivate-dialog"
      >
        <AlertDialogHeader className="text-left">
          <span className="mb-2 flex size-10 items-center justify-center rounded-xl border border-danger bg-surface text-danger">
            <ShieldAlert aria-hidden="true" className="size-5" />
          </span>
          <AlertDialogTitle>Disconnect Repository</AlertDialogTitle>
          <AlertDialogDescription className="wrap-anywhere">
            Are you sure you want to disconnect{" "}
            <strong className="font-semibold text-foreground">{deactivatingRepo.fullName}</strong>?
            <span className="mt-3 block rounded-lg border border-danger bg-surface p-3 text-danger">
              This will pause active ingestion pipelines, revoke autonomous AI workflow triggers,
              and soft-delete the repository record in DevOrbyx.
            </span>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-col">
          <AlertDialogClose
            render={
              <Button
                ref={cancelRef}
                variant="outline"
                disabled={isDeactivating}
                onClick={() => onDismiss()}
              >
                Cancel
              </Button>
            }
          />
          <Button
            variant="destructive"
            loading={isDeactivating}
            disabled={isDeactivating}
            onClick={handleDeactivateRepo}
            data-testid="confirm-deactivate-btn"
          >
            Disconnect
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
