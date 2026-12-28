"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/lib/auth-client";

export interface CommandOrg {
  id: string;
  name: string;
  slug: string;
  role?: string;
}

export interface CommandRepo {
  id: string;
  orgId: string;
  orgSlug?: string;
  fullName: string;
  isActive: boolean;
  ingestionStatus?: string;
}

interface NavigationData {
  orgs: CommandOrg[];
  repos: CommandRepo[];
  error?: string;
}

const emptyNavigation: NavigationData = { orgs: [], repos: [] };

async function readList(url: string, signal: AbortSignal): Promise<Record<string, unknown>[]> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Navigation request failed (${response.status})`);
  const list: unknown = await response.json();
  if (!Array.isArray(list) || list.some((item) => !item || typeof item !== "object")) {
    throw new Error("Invalid navigation response");
  }
  return list;
}

async function loadNavigation(signal: AbortSignal): Promise<NavigationData> {
  try {
    const rawOrgs = await readList("/api/orgs", signal);
    const orgs = rawOrgs.map((org) => ({
      id: String(org.id || ""),
      name: String(org.name || ""),
      slug: String(org.slug || ""),
      role: org.role ? String(org.role) : undefined,
    }));

    const results = await Promise.allSettled(
      orgs.map(async (org) => {
        const rawRepos = await readList(`/api/orgs/${encodeURIComponent(org.id)}/repos`, signal);
        return rawRepos.map((repo) => ({
          id: String(repo.id || ""),
          orgId: org.id,
          orgSlug: org.slug,
          fullName: String(repo.fullName || repo.full_name || ""),
          isActive: Boolean(repo.isActive ?? repo.is_active),
          ingestionStatus: repo.ingestionStatus ? String(repo.ingestionStatus) : undefined,
        }));
      })
    );

    return {
      orgs,
      repos: results.flatMap((result) => (result.status === "fulfilled" ? result.value : [])),
      error: results.some((result) => result.status === "rejected")
        ? "Couldn’t load some repositories."
        : undefined,
    };
  } catch {
    return { ...emptyNavigation, error: "Couldn’t load workspaces." };
  }
}

/** Loads navigation on demand and keeps completed results for the current session. */
export function useCommandMenuData(
  initialOrgs?: CommandOrg[],
  initialRepos?: CommandRepo[],
  open = false
) {
  const { data: session, isPending, error: sessionError, refetch: refetchSession } = useSession();
  const sessionId = session?.session?.id;
  const hasInitialData = initialOrgs !== undefined || initialRepos !== undefined;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    sessionId: string;
    attempt: number;
    data: NavigationData;
  }>();
  const current = sessionId && result?.sessionId === sessionId ? result : undefined;
  const settled = current?.attempt === attempt;

  useEffect(() => {
    if (!open || hasInitialData || isPending || !sessionId || settled) return;

    const controller = new AbortController();
    void loadNavigation(controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ sessionId, attempt, data });
    });
    return () => controller.abort();
  }, [open, hasInitialData, isPending, sessionId, settled, attempt]);

  const data = hasInitialData
    ? { orgs: initialOrgs ?? [], repos: initialRepos ?? [] }
    : (current?.data ?? emptyNavigation);
  const isLoading = open && !hasInitialData && (isPending || Boolean(sessionId && !settled));
  const error =
    !hasInitialData && !isLoading
      ? sessionError
        ? "Couldn’t check your session."
        : data.error
      : undefined;

  return {
    ...data,
    error,
    isLoading,
    hasFetched: hasInitialData || settled,
    refetch: () => {
      if (!open) return;
      if (sessionError) return refetchSession();
      setAttempt((previous) => previous + 1);
    },
  };
}
