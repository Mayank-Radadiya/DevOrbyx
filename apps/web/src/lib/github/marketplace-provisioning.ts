import { eq } from "drizzle-orm";
import { orgs, orgMemberships, orgUsage } from "@/db";
import type { AuthUser } from "@/lib/auth-utils";
import { invalidateUserMembershipsCache } from "@/lib/rbac";
import { slugify } from "@/lib/validations/org";
import { withGitHubInstallationBinding } from "./installation-binding";

/** Creates the explicitly confirmed organization and its owner membership in one transaction. */
export async function provisionGitHubMarketplaceOrg(
  user: AuthUser,
  orgId: string,
  installationId: string
) {
  const username =
    (user as { githubUsername?: string }).githubUsername ||
    user.name ||
    user.email?.split("@")[0] ||
    "User";
  const baseSlug = slugify(username) || "devorbit-org";

  const org = await withGitHubInstallationBinding(installationId, null, async (tx) => {
    const [existing] = await tx
      .select({ id: orgs.id })
      .from(orgs)
      .where(eq(orgs.slug, baseSlug))
      .limit(1);
    const slug = existing ? `${baseSlug}-${crypto.randomUUID().slice(0, 8)}` : baseSlug;

    const [created] = await tx
      .insert(orgs)
      .values({
        id: orgId,
        name: `${username}'s Org`,
        slug,
        githubInstallationId: installationId,
      })
      .returning({ slug: orgs.slug });

    await tx.insert(orgMemberships).values({ orgId, userId: user.id, role: "owner" });
    await tx.insert(orgUsage).values({
      orgId,
      activeRepos: 0,
      monthlyPrReviews: 0,
      monthlyChatQueries: 0,
      billingCycleStart: new Date(),
    });
    return created;
  });

  await invalidateUserMembershipsCache(user.id);
  return org;
}
