"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import type { OrgRole, Repo } from "@/db";
import type { AvailableRepo } from "@/lib/validations/repo";
import { toastManager } from "@/components/ui/toast";

export interface OnboardingOrg {
  id: string;
  name: string;
  slug: string;
  githubInstallationId?: string | null;
  onboardingCompleted?: boolean;
}

export interface OnboardingContextType {
  org: OnboardingOrg;
  currentUserRole: OrgRole;
  currentStep: number;
  goToStep: (step: number) => void;
  nextStep: () => void;
  prevStep: () => void;
  availableRepos: AvailableRepo[];
  activeRepos: Repo[];
  isLoadingAvailable: boolean;
  isLoadingActive: boolean;
  isAppNotConnected: boolean;
  availableError: string | null;
  activatingRepoId: number | string | null;
  selectedRepoId: string | null;
  setSelectedRepoId: (id: string | null) => void;
  isCompleting: boolean;
  activateRepo: (repo: AvailableRepo) => Promise<boolean>;
  completeOnboarding: () => Promise<void>;
  skipOnboarding: () => Promise<void>;
  refreshRepos: () => Promise<void>;
  githubAppSlug?: string;
}

const OnboardingContext = createContext<OnboardingContextType | null>(null);

export interface OnboardingProviderProps {
  children: ReactNode;
  org: OnboardingOrg;
  currentUserRole: OrgRole;
  initialStep?: number;
  githubAppSlug?: string;
}

export function OnboardingProvider({
  children,
  org,
  currentUserRole,
  initialStep = 1,
  githubAppSlug = process.env.NEXT_PUBLIC_GITHUB_APP_SLUG,
}: OnboardingProviderProps) {
  const router = useRouter();
  const storageKey = `devorbit_onboarding_step_${org.id}`;

  const [currentStep, setCurrentStep] = useState<number>(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = parseInt(saved, 10);
        if (parsed >= 1 && parsed <= 4) return parsed;
      }
    }
    return Math.max(1, Math.min(4, initialStep));
  });

  const [availableRepos, setAvailableRepos] = useState<AvailableRepo[]>([]);
  const [activeRepos, setActiveRepos] = useState<Repo[]>([]);
  const [isLoadingAvailable, setIsLoadingAvailable] = useState<boolean>(
    Boolean(org.githubInstallationId && org.githubInstallationId.trim().length > 0)
  );
  const [isLoadingActive, setIsLoadingActive] = useState<boolean>(true);
  const [availableError, setAvailableError] = useState<string | null>(null);
  const [isAppNotConnected, setIsAppNotConnected] = useState<boolean>(
    !org.githubInstallationId || org.githubInstallationId.trim().length === 0
  );
  const [activatingRepoId, setActivatingRepoId] = useState<number | string | null>(null);
  const [selectedRepoId, setSelectedRepoId] = useState<string | null>(null);
  const [isCompleting, setIsCompleting] = useState<boolean>(false);

  // Sync step to localStorage
  useEffect(() => {
    if (typeof window !== "undefined") {
      localStorage.setItem(storageKey, String(currentStep));
    }
  }, [currentStep, storageKey]);

  // Fetch active repositories
  const fetchActiveRepos = useCallback(
    async (isSilent = false) => {
      if (!isSilent) setIsLoadingActive(true);
      try {
        const res = await fetch(`/api/orgs/${org.id}/repos`, {
          method: "GET",
          headers: { "Content-Type": "application/json" },
        });
        if (res.ok) {
          const data: Repo[] = await res.json();
          setActiveRepos(data);
          if (data.length > 0 && !selectedRepoId) {
            setSelectedRepoId(data[0].id);
          }
        }
      } catch (err) {
        console.error("Failed to fetch active repos:", err);
      } finally {
        if (!isSilent) setIsLoadingActive(false);
      }
    },
    [org.id, selectedRepoId]
  );

  // Fetch available repositories from GitHub
  const fetchAvailableRepos = useCallback(
    async (isSilent = false) => {
      if (!isSilent) setIsLoadingAvailable(true);
      setAvailableError(null);

      if (!org.githubInstallationId || org.githubInstallationId.trim().length === 0) {
        setIsAppNotConnected(true);
        setIsLoadingAvailable(false);
        return;
      }

      try {
        const res = await fetch(`/api/orgs/${org.id}/repos/available`, {
          method: "GET",
          headers: { "Content-Type": "application/json" },
        });

        if (res.status === 400) {
          const body = await res.json().catch(() => ({}));
          if (body.error && String(body.error).toLowerCase().includes("github app not connected")) {
            setIsAppNotConnected(true);
            setAvailableRepos([]);
            return;
          }
        }

        if (res.ok) {
          const data: AvailableRepo[] = await res.json();
          setAvailableRepos(data);
          setIsAppNotConnected(false);
        } else {
          const errorData = await res.json().catch(() => ({}));
          setAvailableError(
            errorData.error || "Failed to load repositories from GitHub. Please verify permissions."
          );
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Network error fetching repositories";
        setAvailableError(msg);
      } finally {
        if (!isSilent) setIsLoadingAvailable(false);
      }
    },
    [org.id, org.githubInstallationId]
  );

  useEffect(() => {
    fetchActiveRepos(false);
    fetchAvailableRepos(false);
  }, [fetchActiveRepos, fetchAvailableRepos]);

  const refreshRepos = useCallback(async () => {
    await Promise.all([fetchActiveRepos(false), fetchAvailableRepos(false)]);
  }, [fetchActiveRepos, fetchAvailableRepos]);

  // Activate repository
  const activateRepo = useCallback(
    async (repo: AvailableRepo): Promise<boolean> => {
      try {
        setActivatingRepoId(repo.github_repo_id);
        const res = await fetch(`/api/orgs/${org.id}/repos`, {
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
          return false;
        }

        const activated: Repo = data;
        setActiveRepos((prev) => {
          const filtered = prev.filter(
            (r) => String(r.githubRepoId) !== String(repo.github_repo_id)
          );
          return [activated, ...filtered];
        });

        setSelectedRepoId(activated.id);

        toastManager.add({
          title: "Repository Activated",
          description: `${repo.full_name} is now connected and queued for ingestion.`,
          type: "success",
        });

        fetchActiveRepos(true);
        return true;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "An unexpected error occurred.";
        toastManager.add({ title: "Activation Failed", description: msg, type: "error" });
        return false;
      } finally {
        setActivatingRepoId(null);
      }
    },
    [org.id, fetchActiveRepos]
  );

  // Complete onboarding
  const completeOnboarding = useCallback(async () => {
    setIsCompleting(true);
    try {
      const res = await fetch(`/api/orgs/${org.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onboardingCompleted: true }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toastManager.add({
          title: "Error Completing Onboarding",
          description: data.error || "Failed to update onboarding status.",
          type: "error",
        });
        return;
      }

      if (typeof window !== "undefined") {
        localStorage.removeItem(storageKey);
      }

      toastManager.add({
        title: "Workspace Initialized",
        description: "Welcome to DevOrbit! Your workspace is ready.",
        type: "success",
      });

      router.push(`/dashboard/${org.slug}`);
      router.refresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Network error";
      toastManager.add({ title: "Error", description: msg, type: "error" });
    } finally {
      setIsCompleting(false);
    }
  }, [org.id, org.slug, router, storageKey]);

  // Skip onboarding
  const skipOnboarding = useCallback(async () => {
    setIsCompleting(true);
    try {
      const res = await fetch(`/api/orgs/${org.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onboardingCompleted: true }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toastManager.add({
          title: "Error Skipping Onboarding",
          description: data.error || "Failed to update onboarding status.",
          type: "error",
        });
        return;
      }

      if (typeof window !== "undefined") {
        localStorage.removeItem(storageKey);
      }

      router.push(`/dashboard/${org.slug}`);
      router.refresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Network error";
      toastManager.add({ title: "Error", description: msg, type: "error" });
    } finally {
      setIsCompleting(false);
    }
  }, [org.id, org.slug, router, storageKey]);

  const goToStep = (step: number) => {
    const clamped = Math.max(1, Math.min(4, step));
    setCurrentStep(clamped);
  };

  const nextStep = () => {
    setCurrentStep((prev) => Math.min(4, prev + 1));
  };

  const prevStep = () => {
    setCurrentStep((prev) => Math.max(1, prev - 1));
  };

  return (
    <OnboardingContext.Provider
      value={{
        org,
        currentUserRole,
        currentStep,
        goToStep,
        nextStep,
        prevStep,
        availableRepos,
        activeRepos,
        isLoadingAvailable,
        isLoadingActive,
        isAppNotConnected,
        availableError,
        activatingRepoId,
        selectedRepoId,
        setSelectedRepoId,
        isCompleting,
        activateRepo,
        completeOnboarding,
        skipOnboarding,
        refreshRepos,
        githubAppSlug,
      }}
    >
      {children}
    </OnboardingContext.Provider>
  );
}

export function useOnboarding(): OnboardingContextType {
  const ctx = useContext(OnboardingContext);
  if (!ctx) {
    throw new Error("useOnboarding must be used within an OnboardingProvider");
  }
  return ctx;
}
