import { eq } from "drizzle-orm";
import { db, orgs } from "@/db";
import { ConflictError } from "@/lib/exceptions";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** A binding exists in another organization, including one that was soft-deleted. */
export class GitHubInstallationConflict extends ConflictError {
  constructor() {
    super("GitHub installation is already linked to an organization");
  }
}

/** Checks existing bindings and saves the requested link in one transaction. */
export async function withGitHubInstallationBinding<T>(
  installationId: string,
  orgId: string | null,
  save: (tx: Transaction) => Promise<T>
): Promise<T> {
  try {
    return await db.transaction(async (tx) => {
      // Two matches suffice to detect a conflicting legacy binding even if one is the target.
      const bindings = await tx
        .select({ id: orgs.id })
        .from(orgs)
        .where(eq(orgs.githubInstallationId, installationId))
        .limit(2);

      if (bindings.some((binding) => binding.id !== orgId)) {
        throw new GitHubInstallationConflict();
      }

      return save(tx);
    });
  } catch (error) {
    // The unique index also closes the race when two transactions see an unbound installation.
    const cause = error instanceof Error ? (error.cause ?? error) : error;
    if (
      cause &&
      typeof cause === "object" &&
      "code" in cause &&
      cause.code === "23505" &&
      "constraint_name" in cause &&
      cause.constraint_name === "orgs_github_installation_id_unique"
    ) {
      throw new GitHubInstallationConflict();
    }
    throw error;
  }
}

/** Links an installation to an existing organization and returns its installation ID. */
export async function bindGitHubInstallation(
  orgId: string,
  installationId: string
): Promise<string> {
  await withGitHubInstallationBinding(installationId, orgId, async (tx) => {
    await tx
      .update(orgs)
      .set({ githubInstallationId: installationId, updatedAt: new Date() })
      .where(eq(orgs.id, orgId));
  });
  return installationId;
}
