import { useState, type Dispatch, type SetStateAction } from "react";
import type { Repo } from "@/db";
import type { AvailableRepo } from "@/lib/validations/repo";
import { toastManager } from "@/components/ui/toast";

/** Applies the existing activation and disconnection actions to the active inventory. */
export function useRepoConnectActions({
  orgId,
  canManage,
  setActiveRepos,
  fetchActiveRepos,
}: {
  orgId: string;
  canManage: boolean;
  setActiveRepos: Dispatch<SetStateAction<Repo[]>>;
  fetchActiveRepos: (isSilent?: boolean) => Promise<void>;
}) {
  const [activatingRepoId, setActivatingRepoId] = useState<number | string | null>(null);
  const [deactivatingRepo, setDeactivatingRepo] = useState<Repo | null>(null);
  const [isDeactivating, setIsDeactivating] = useState<boolean>(false);

  const handleActivateRepo = async (repo: AvailableRepo) => {
    if (!canManage) return;
    try {
      setActivatingRepoId(repo.github_repo_id);
      const res = await fetch(`/api/orgs/${orgId}/repos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          github_repo_id: repo.github_repo_id,
          full_name: repo.full_name,
          default_branch: repo.default_branch,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        toastManager.add({
          title: "Activation Failed",
          description: data.error || "Could not activate repository.",
          type: "error",
        });
        return;
      }

      const activatedRecord: Repo = data;
      setActiveRepos((prev) => {
        const withoutCurrent = prev.filter(
          (r) => String(r.githubRepoId) !== String(repo.github_repo_id)
        );
        return [activatedRecord, ...withoutCurrent];
      });

      toastManager.add({
        title: "Repository Activated",
        description: `${repo.full_name} is now queued for indexing.`,
        type: "success",
      });

      fetchActiveRepos(true);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "An unexpected error occurred.";
      toastManager.add({ title: "Activation Failed", description: message, type: "error" });
    } finally {
      setActivatingRepoId(null);
    }
  };

  const handleDeactivateRepo = async () => {
    if (!deactivatingRepo || !canManage) return;
    try {
      setIsDeactivating(true);
      const res = await fetch(`/api/orgs/${orgId}/repos/${deactivatingRepo.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
      });

      const data = await res.json();
      if (!res.ok) {
        toastManager.add({
          title: "Disconnection Failed",
          description: data.error || "Could not disconnect repository.",
          type: "error",
        });
        return;
      }

      setActiveRepos((prev) => prev.filter((r) => r.id !== deactivatingRepo.id));
      toastManager.add({
        title: "Repository Disconnected",
        description: `${deactivatingRepo.fullName} was deactivated successfully.`,
        type: "success",
      });
      setDeactivatingRepo(null);
      fetchActiveRepos(true);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "An unexpected error occurred.";
      toastManager.add({ title: "Disconnection Failed", description: message, type: "error" });
    } finally {
      setIsDeactivating(false);
    }
  };

  return {
    activatingRepoId,
    handleActivateRepo,
    deactivatingRepo,
    setDeactivatingRepo,
    isDeactivating,
    handleDeactivateRepo,
  };
}
