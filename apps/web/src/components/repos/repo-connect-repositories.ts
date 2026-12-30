import type { Repo } from "@/db";

/** Reads the active inventory from the existing membership-gated repository endpoint. */
export async function fetchConnectedRepos(orgId: string, signal?: AbortSignal) {
  const response = await fetch(`/api/orgs/${orgId}/repos`, {
    method: "GET",
    headers: { "Content-Type": "application/json" },
    signal,
  });
  if (!response.ok) return null;
  return (await response.json()) as Repo[];
}
