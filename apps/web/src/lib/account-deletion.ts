import { and, count, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, orgMemberships, orgs, users } from "@/db";

/** Loads the caller's billing scope and prevents deletion if an active organization would lose its last owner. */
export async function checkAccountDeletionOwnership(userId: string) {
  const ownedOrganizations = await db
    .select({
      orgId: orgMemberships.orgId,
      orgName: orgs.name,
      stripeSubscriptionId: orgs.stripeSubscriptionId,
    })
    .from(orgMemberships)
    .innerJoin(orgs, eq(orgMemberships.orgId, orgs.id))
    .where(
      and(
        eq(orgMemberships.userId, userId),
        eq(orgMemberships.role, "owner"),
        isNull(orgs.deletedAt)
      )
    );

  for (const org of ownedOrganizations) {
    const [owners] = await db
      .select({ count: count() })
      .from(orgMemberships)
      .innerJoin(users, eq(orgMemberships.userId, users.id))
      .where(
        and(
          eq(orgMemberships.orgId, org.orgId),
          eq(orgMemberships.role, "owner"),
          isNull(users.deletedAt)
        )
      );

    if (Number(owners?.count ?? 0) <= 1) {
      return {
        rejection: NextResponse.json(
          {
            error: `Cannot delete account while being the sole owner of organization '${org.orgName}'. Please transfer ownership or delete the organization first.`,
            code: "SOLE_OWNER_CONSTRAINT",
            orgId: org.orgId,
            orgName: org.orgName,
          },
          { status: 400 }
        ),
      };
    }
  }

  return { ownedOrganizations };
}
