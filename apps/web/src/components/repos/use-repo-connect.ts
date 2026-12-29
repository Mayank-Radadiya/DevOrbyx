import { useCallback, useEffect, useState } from "react";
import type { Repo } from "@/db";
import type { AvailableRepo } from "@/lib/validations/repo";
import { toastManager } from "@/components/ui/toast";
import { isInstallationUnavailable, normalizeInstallationId } from "./repo-connect-installation";

type RepositoryTab = "active" | "available";

/** Polls connection and repository state and owns activation and deactivation. */
export function useRepoConnect({
  canManage,
  githubAppSlug,
  githubInstallationId,
  orgId,
  pollingIntervalMs,
}: {
  canManage: boolean;
  githubAppSlug?: string;
  githubInstallationId: string | null | undefined;
  orgId: string;
  pollingIntervalMs: number;
}) {
  const [currentInstallationId, setCurrentInstallationId] = useState<string | null>(
    normalizeInstallationId(githubInstallationId)
  );
  const [availableRepos, setAvailableRepos] = useState<AvailableRepo[]>([]);
  const [activeRepos, setActiveRepos] = useState<Repo[]>([]);
  const [isLoadingAvailable, setIsLoadingAvailable] = useState<boolean>(
    Boolean(currentInstallationId && canManage)
  );
  const [isLoadingActive, setIsLoadingActive] = useState<boolean>(Boolean(currentInstallationId));
  const [availableError, setAvailableError] = useState<string | null>(null);
  const [isAppNotConnected, setIsAppNotConnected] = useState<boolean>(!currentInstallationId);

  const [activeTab, setActiveTab] = useState<RepositoryTab>("active");
  const [hasAutoSwitchedTab, setHasAutoSwitchedTab] = useState<boolean>(false);
  const [activatingRepoId, setActivatingRepoId] = useState<number | string | null>(null);
  const [deactivatingRepo, setDeactivatingRepo] = useState<Repo | null>(null);
  const [isDeactivating, setIsDeactivating] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date>(new Date());
  const [isConnecting, setIsConnecting] = useState<boolean>(false);

  // Sync prop changes into currentInstallationId
  useEffect(() => {
    const installationId = normalizeInstallationId(githubInstallationId);
    if (installationId) {
      setCurrentInstallationId(installationId);
      setIsAppNotConnected(false);
    } else if (githubInstallationId === null) {
      setCurrentInstallationId(null);
      setIsAppNotConnected(true);
    }
  }, [githubInstallationId]);

  // Support ?tab=available in URL search params (e.g. after OAuth / installation callback redirect)
  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("tab") === "available") {
        setActiveTab("available");
        setHasAutoSwitchedTab(true);
      }
    }
  }, []);

  // When available repos load, if active repos count is 0 and available repos exist, switch to available tab once
  useEffect(() => {
    if (!hasAutoSwitchedTab && activeRepos.length === 0 && availableRepos.length > 0) {
      setActiveTab("available");
      setHasAutoSwitchedTab(true);
    }
  }, [hasAutoSwitchedTab, activeRepos.length, availableRepos.length]);

  const refreshOrgStatus = useCallback(async () => {
    try {
      const res = await fetch(`/api/orgs/${orgId}`, {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      });
      if (res.ok) {
        const orgData = await res.json();
        const instId = normalizeInstallationId(orgData.githubInstallationId);
        setCurrentInstallationId(instId);
        setIsAppNotConnected(!instId);
        if (instId) {
          setIsConnecting(false);
        }
        return instId;
      }
    } catch (err) {
      console.error("Failed to check organization status:", err);
    }
    return currentInstallationId;
  }, [orgId, currentInstallationId]);

  const fetchActiveRepos = useCallback(
    async (isSilent = false) => {
      if (!isSilent) setIsLoadingActive(true);
      try {
        const res = await fetch(`/api/orgs/${orgId}/repos`, {
          method: "GET",
          headers: { "Content-Type": "application/json" },
        });
        if (res.ok) {
          const data: Repo[] = await res.json();
          setActiveRepos(data);
          setLastSyncedAt(new Date());
          if (data.length > 0) {
            setIsAppNotConnected(false);
            setIsConnecting(false);
          }
        }
      } catch (err) {
        console.error("Failed to fetch active repositories:", err);
      } finally {
        if (!isSilent) setIsLoadingActive(false);
      }
    },
    [orgId]
  );

  const fetchAvailableRepos = useCallback(
    async (isSilent = false) => {
      if (!isSilent) setIsLoadingAvailable(true);
      setAvailableError(null);

      if (!canManage) {
        setIsLoadingAvailable(false);
        return;
      }

      try {
        const res = await fetch(`/api/orgs/${orgId}/repos/available`, {
          method: "GET",
          headers: { "Content-Type": "application/json" },
        });

        if (res.status === 400 || res.status === 404) {
          const body = await res.json().catch(() => ({}));
          if (isInstallationUnavailable(String(body.error || body.details || ""))) {
            setIsAppNotConnected(true);
            setCurrentInstallationId(null);
            setAvailableRepos([]);
            setIsConnecting(false);
            return;
          }
        }

        if (res.ok) {
          const data: AvailableRepo[] = await res.json();
          setAvailableRepos(data);
          setIsAppNotConnected(false);
          setAvailableError(null);
          setIsConnecting(false);
          // Sync org status to pick up any reconciled installation ID
          void refreshOrgStatus();
        } else {
          const errorData = await res.json().catch(() => ({}));
          setAvailableError(
            errorData.error || "Failed to load available repositories from GitHub."
          );
          setIsConnecting(false);
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Network error fetching repositories";
        setAvailableError(message);
        setIsConnecting(false);
      } finally {
        if (!isSilent) setIsLoadingAvailable(false);
      }
    },
    [orgId, canManage, refreshOrgStatus]
  );

  const refreshAll = useCallback(
    async (isSilent = false) => {
      await refreshOrgStatus();
      await Promise.all([fetchActiveRepos(isSilent), fetchAvailableRepos(isSilent)]);
    },
    [refreshOrgStatus, fetchActiveRepos, fetchAvailableRepos]
  );

  useEffect(() => {
    fetchActiveRepos(false);
    fetchAvailableRepos(false);
  }, [fetchActiveRepos, fetchAvailableRepos]);

  // Telemetry heartbeat and auto-polling
  useEffect(() => {
    const interval = setInterval(() => {
      fetchActiveRepos(true);
      if (
        activeTab === "available" ||
        activeRepos.length === 0 ||
        isConnecting ||
        isAppNotConnected
      ) {
        fetchAvailableRepos(true);
        if (isConnecting || isAppNotConnected) {
          void refreshOrgStatus();
        }
      }
    }, pollingIntervalMs);
    return () => clearInterval(interval);
  }, [
    fetchActiveRepos,
    fetchAvailableRepos,
    refreshOrgStatus,
    activeTab,
    activeRepos.length,
    isConnecting,
    isAppNotConnected,
    pollingIntervalMs,
  ]);

  // Window focus and visibility change auto-refresh (e.g. returning from GitHub App install tab)
  useEffect(() => {
    const handleFocusOrVisibility = () => {
      if (document.visibilityState === "visible") {
        setIsConnecting(false);
        void refreshAll(true);
      }
    };

    window.addEventListener("focus", handleFocusOrVisibility);
    document.addEventListener("visibilitychange", handleFocusOrVisibility);
    return () => {
      window.removeEventListener("focus", handleFocusOrVisibility);
      document.removeEventListener("visibilitychange", handleFocusOrVisibility);
    };
  }, [refreshAll]);

  // ── Actions ────────────────────────────────────────────────────────────────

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

  const handleConnectClick = () => {
    if (githubAppSlug) {
      setIsConnecting(true);
      setTimeout(() => {
        setIsConnecting(false);
      }, 30000);
    }
  };
  return {
    currentInstallationId,
    isAppNotConnected,
    isConnecting,
    handleConnectClick,
    activeRepos,
    availableRepos,
    isLoadingActive,
    isLoadingAvailable,
    availableError,
    activeTab,
    setActiveTab,
    lastSyncedAt,
    refreshAll,
    fetchAvailableRepos,
    activatingRepoId,
    handleActivateRepo,
    deactivatingRepo,
    setDeactivatingRepo,
    isDeactivating,
    handleDeactivateRepo,
  };
}
