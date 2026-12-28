import { and, eq } from "drizzle-orm";
import { Octokit } from "@octokit/rest";
import { accounts, db } from "@/db";
import { getAppOctokit } from "@/lib/github";

/** Validates the numeric installation identifier GitHub sends to its callbacks. */
export function isGitHubInstallationId(value: unknown): value is string {
  return (
    typeof value === "string" && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value))
  );
}

/** Checks that the caller owns the installation account or administers its GitHub organization. */
export async function canManageGitHubInstallation(
  userId: string,
  rawInstallationId: string
): Promise<boolean> {
  if (!isGitHubInstallationId(rawInstallationId)) return false;
  const installationId = Number(rawInstallationId);

  try {
    const [linked] = await db
      .select({ accountId: accounts.accountId, accessToken: accounts.accessToken })
      .from(accounts)
      .where(and(eq(accounts.userId, userId), eq(accounts.providerId, "github")))
      .limit(1);
    if (!linked?.accountId) return false;

    const { data: installation } = await getAppOctokit().rest.apps.getInstallation({
      installation_id: installationId,
    });
    const owner = installation.account;
    if (!owner || !("login" in owner) || installation.suspended_at) return false;
    if (owner.type === "User") return String(owner.id) === linked.accountId;
    if (owner.type !== "Organization" || !linked.accessToken) return false;

    const { data: membership } = await new Octokit({
      auth: linked.accessToken,
    }).rest.orgs.getMembershipForAuthenticatedUser({ org: owner.login });
    return (
      membership.state === "active" &&
      membership.role === "admin" &&
      String(membership.user?.id) === linked.accountId &&
      membership.organization?.id === owner.id
    );
  } catch {
    return false;
  }
}
