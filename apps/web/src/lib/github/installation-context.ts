import { and, eq, isNull } from "drizzle-orm";
import { db, orgs } from "@/db";
import { BadRequestError, ForbiddenError, NotFoundError } from "@/lib/exceptions";
import { getUserOrgRole } from "@/lib/rbac";
import { consumeGitHubInstallState, readGitHubInstallState } from "./installation-state";

/** Checks fresh local ownership for GitHub App installation operations. */
export async function isGitHubInstallationOwner(userId: string, orgId: string): Promise<boolean> {
  return (await getUserOrgRole(userId, orgId)) === "owner";
}

/** Resolves an owner-authorized org from a single-use, actor-bound install intent. */
export async function takeGitHubInstallationContext(params: URLSearchParams, userId: string) {
  const states = params.getAll("state");
  if (states.length !== 1 || !states[0]) {
    throw new BadRequestError(
      "A single GitHub installation state is required. Start from DevOrbit."
    );
  }
  if (params.has("orgId") || params.has("org_id")) {
    throw new ForbiddenError("The organization must come from GitHub installation state.");
  }

  const state = await readGitHubInstallState(states[0], userId);
  if (state.action === "provision" || !(await isGitHubInstallationOwner(userId, state.orgId))) {
    throw new ForbiddenError(
      "Organization owner role required to configure GitHub App installation"
    );
  }

  const [org] = await db
    .select({ id: orgs.id, slug: orgs.slug })
    .from(orgs)
    .where(and(eq(orgs.id, state.orgId), isNull(orgs.deletedAt)))
    .limit(1);
  if (!org) throw new NotFoundError("Organization not found");

  await consumeGitHubInstallState(state.nonce);
  return { ...org, onboarding: state.action === "onboarding" };
}
