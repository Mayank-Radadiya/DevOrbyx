import { and, eq, isNull, or } from "drizzle-orm";
import { db, orgs } from "@/db";
import { ConflictError } from "@/lib/exceptions";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** An existing installation binding conflicts with the requested link. */
export class GitHubInstallationConflict extends ConflictError {
  constructor(message = "GitHub installation is already linked to an organization") {
    super(message);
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
    // The UPDATE predicate is rechecked under the row lock if another link wins the race.
    const [updated] = await tx
      .update(orgs)
      .set({ githubInstallationId: installationId, updatedAt: new Date() })
      .where(
        and(
          eq(orgs.id, orgId),
          isNull(orgs.deletedAt),
          or(isNull(orgs.githubInstallationId), eq(orgs.githubInstallationId, installationId))
        )
      )
      .returning({ id: orgs.id });
    if (!updated) {
      throw new GitHubInstallationConflict(
        "Could not link GitHub installation. Clear the existing connection before linking a different installation."
      );
    }
  });
  return installationId;
}
