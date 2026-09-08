/**
 * Tasks 166-169 — Public claim flow + sponsored compute.
 *
 * Pure helpers (no DB) so they stay unit-testable:
 * - public repo boundary (opt-in via isPrivate=false + isActive)
 * - sponsor billing attribution (sponsored repo bills sponsor org, else owning org)
 */

/** Minimal repo shape needed for boundary + billing decisions. */
export interface ClaimRepoRow {
  id: string;
  orgId: string;
  fullName: string;
  isActive: boolean;
  isPrivate: boolean;
  isSponsored?: boolean | null;
  sponsorOrgId?: string | null;
}

/** Task 166: public discovery only lists active, non-private repos. Never leak private. */
export function isPubliclyListable(r: Pick<ClaimRepoRow, "isActive" | "isPrivate">): boolean {
  return r.isActive === true && r.isPrivate === false;
}

/** Task 167: only issues on publicly listable repos are claimable by outsiders. */
export function canClaimIssue(repo: Pick<ClaimRepoRow, "isActive" | "isPrivate">): boolean {
  return isPubliclyListable(repo);
}

/**
 * Task 169: sponsored repos bill the sponsor org; everyone else bills the owning org.
 * Falls back to owning org when sponsored flag set without a sponsor id (fail-closed billing).
 */
export function getBillingOrgId(
  repo: Pick<ClaimRepoRow, "orgId" | "isSponsored" | "sponsorOrgId">
): string {
  if (
    repo.isSponsored === true &&
    typeof repo.sponsorOrgId === "string" &&
    repo.sponsorOrgId.length > 0
  ) {
    return repo.sponsorOrgId;
  }
  return repo.orgId;
}

/** Task 166: case-insensitive repo-name search (no language column exists — name only). */
export function matchesRepoSearch(fullName: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return fullName.toLowerCase().includes(q);
}
