import { and, eq, ne } from "drizzle-orm";
import { db, orgMemberships, orgs } from "@/db";
import { invalidateUserMembershipsCache } from "@/lib/rbac";
import { createScimError } from "@/lib/scim";

type Removal = "removed" | "missing" | "last-owner";

/** Removes a SCIM-managed membership while retaining at least one organization owner. */
export async function removeScimMembership(orgId: string, userId: string): Promise<Removal> {
  const result = await db.transaction(async (tx): Promise<Removal> => {
    // Serialize SCIM deprovisioning in this tenant, including concurrent owner removals.
    await tx.select({ id: orgs.id }).from(orgs).where(eq(orgs.id, orgId)).for("update");

    const scope = and(eq(orgMemberships.orgId, orgId), eq(orgMemberships.userId, userId));
    const [member] = await tx
      .select({ role: orgMemberships.role })
      .from(orgMemberships)
      .where(scope)
      .for("update");

    if (!member) return "missing";

    if (member.role === "owner") {
      const [otherOwner] = await tx
        .select({ id: orgMemberships.id })
        .from(orgMemberships)
        .where(
          and(
            eq(orgMemberships.orgId, orgId),
            eq(orgMemberships.role, "owner"),
            ne(orgMemberships.userId, userId)
          )
        )
        .limit(1)
        .for("update");

      if (!otherOwner) return "last-owner";
    }

    await tx.delete(orgMemberships).where(scope);
    return "removed";
  });

  if (result === "removed") await invalidateUserMembershipsCache(userId);
  return result;
}

/** Formats the tenant's SCIM error for a denied membership removal. */
export function scimRemovalError(result: Exclude<Removal, "removed">) {
  if (result === "last-owner") {
    return createScimError(403, "Cannot remove the last owner of the organization");
  }
  return createScimError(404, "User not found in this organization", "notFound");
}
