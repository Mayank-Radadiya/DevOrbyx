import { and, eq, isNull, ne } from "drizzle-orm";
import { db, orgMemberships, orgs, scimDeactivatedMembers, users } from "@/db";
import { invalidateUserMembershipsCache } from "@/lib/rbac";
import { createScimError } from "@/lib/scim";

type Removal = "removed" | "missing" | "last-owner";
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Serializes SCIM membership writes and checks that the organization is still active. */
export async function lockScimOrganization(tx: Transaction, orgId: string): Promise<boolean> {
  const [org] = await tx
    .select({ id: orgs.id })
    .from(orgs)
    .where(and(eq(orgs.id, orgId), isNull(orgs.deletedAt)))
    .for("update");
  return Boolean(org);
}

/** Grants viewer access and consumes any outstanding SCIM deactivation for this tenant. */
export async function grantScimMembership(tx: Transaction, orgId: string, userId: string) {
  await tx
    .insert(orgMemberships)
    .values({ orgId, userId, role: "viewer" })
    .onConflictDoNothing({ target: [orgMemberships.orgId, orgMemberships.userId] });
  await tx
    .delete(scimDeactivatedMembers)
    .where(and(eq(scimDeactivatedMembers.orgId, orgId), eq(scimDeactivatedMembers.userId, userId)));
}

/** Reactivates a user previously deprovisioned by SCIM in this organization. */
export async function reactivateScimMembership(orgId: string, userId: string) {
  const user = await db.transaction(async (tx) => {
    if (!(await lockScimOrganization(tx, orgId))) return undefined;

    const [entry] = await tx
      .select({ user: users })
      .from(scimDeactivatedMembers)
      .innerJoin(users, eq(scimDeactivatedMembers.userId, users.id))
      .where(
        and(
          eq(scimDeactivatedMembers.orgId, orgId),
          eq(scimDeactivatedMembers.userId, userId),
          isNull(users.deletedAt)
        )
      )
      .for("update", { of: users });

    if (!entry) return undefined;

    await grantScimMembership(tx, orgId, userId);
    return entry.user;
  });

  if (user) await invalidateUserMembershipsCache(userId);
  return user;
}

/** Removes a SCIM-managed membership while retaining at least one organization owner. */
export async function removeScimMembership(orgId: string, userId: string): Promise<Removal> {
  const result = await db.transaction(async (tx): Promise<Removal> => {
    if (!(await lockScimOrganization(tx, orgId))) return "missing";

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
    await tx.insert(scimDeactivatedMembers).values({ orgId, userId }).onConflictDoNothing();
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
