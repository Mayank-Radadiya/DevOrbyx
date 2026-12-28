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
  return (
    <AlertDialog open onOpenChange={(open) => !open && onDismiss()}>
      <AlertDialogPortal>
        <AlertDialogBackdrop className="bg-black/60 backdrop-blur-xs" />
        <AlertDialogViewport>
          <AlertDialogPopup
            className="max-w-md rounded-3xl border border-zinc-200/80 bg-white/95 p-6 shadow-2xl backdrop-blur-2xl dark:border-white/10 dark:bg-[#0a0b10]/95"
            data-testid="deactivate-dialog"
          >
            <AlertDialogHeader>
              <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl border border-red-500/20 bg-red-500/10 text-red-600 dark:border-red-500/30 dark:text-red-400">
                <ShieldAlert className="size-6" />
              </div>
              <AlertDialogTitle className="text-center font-sans text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                Disconnect Repository
              </AlertDialogTitle>
              <AlertDialogDescription className="mt-2 text-center font-sans text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                Are you sure you want to disconnect{" "}
                <strong className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {deactivatingRepo.fullName}
                </strong>
                ?
                <span className="mt-2 block rounded-xl border border-red-500/15 bg-red-50/50 p-3 text-left font-sans text-[11px] text-red-700 dark:border-red-500/20 dark:bg-red-950/30 dark:text-red-300">
                  This will pause active ingestion pipelines, revoke autonomous AI workflow
                  triggers, and soft-delete the repository record in DevOrbit.
                </span>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="mt-6 flex items-center justify-end gap-2.5">
              <AlertDialogClose
                render={
                  <Button
                    variant="outline"
                    disabled={isDeactivating}
                    onClick={() => onDismiss()}
                    className="rounded-xl font-medium"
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
                className="rounded-xl font-semibold bg-red-600 hover:bg-red-700 text-white shadow-xs"
                data-testid="confirm-deactivate-btn"
              >
                Disconnect
              </Button>
            </AlertDialogFooter>
          </AlertDialogPopup>
        </AlertDialogViewport>
      </AlertDialogPortal>
    </AlertDialog>
  );
}
