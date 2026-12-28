import { and, eq, isNull } from "drizzle-orm";
import { db, orgMemberships, orgs } from "@/db";

/** Resolves optional organization context visible to the signed-in feedback author. */
export async function findFeedbackOrganization(
  userId: string,
  context: { id: string } | { slug: string }
) {
  try {
    const [org] = await db
      .select({ id: orgs.id, slug: orgs.slug })
      .from(orgs)
      .innerJoin(orgMemberships, eq(orgMemberships.orgId, orgs.id))
      .where(
        and(
          "id" in context ? eq(orgs.id, context.id) : eq(orgs.slug, context.slug),
          eq(orgMemberships.userId, userId),
          isNull(orgs.deletedAt)
        )
      )
      .limit(1);
    return org;
  } catch (error) {
    console.warn("[Feedback API] Could not resolve organization context:", error);
    return undefined;
  }
}
