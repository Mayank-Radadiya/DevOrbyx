import type { Repo } from "@/db";
import type { AvailableRepo } from "@/lib/validations/repo";

type ActiveRepoIdentity = Pick<Repo, "githubRepoId" | "fullName">;

/** Removes GitHub results already active by ID or case-insensitive full name. */
export function getUnactivatedRepos(available: AvailableRepo[], active: ActiveRepoIdentity[]) {
  const activeIds = new Set(active.map((repo) => String(repo.githubRepoId)));
  const activeNames = new Set(active.map((repo) => repo.fullName.toLowerCase()));

  return available.filter(
    (repo) =>
      !activeIds.has(String(repo.github_repo_id)) && !activeNames.has(repo.full_name.toLowerCase())
  );
}

/** Filters repository names and default branches, ignoring search case and padding. */
export function searchActiveRepos<T extends Pick<Repo, "fullName" | "defaultBranch">>(
  repos: T[],
  query: string
) {
  const q = query.trim().toLowerCase();
  if (!q) return repos;
  return repos.filter(
    (repo) =>
      repo.fullName.toLowerCase().includes(q) || repo.defaultBranch.toLowerCase().includes(q)
  );
}

/** Filters GitHub repository results, including results without a default branch. */
export function searchAvailableRepos(repos: AvailableRepo[], query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return repos;
  return repos.filter(
    (repo) =>
      repo.full_name.toLowerCase().includes(q) ||
      (repo.default_branch || "").toLowerCase().includes(q)
  );
}
