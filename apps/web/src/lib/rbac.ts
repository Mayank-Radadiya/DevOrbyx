import { db, orgMemberships, type OrgRole } from "@/db";
import { orgRoleZodSchema } from "@devorbyx/db";
import { and, eq } from "drizzle-orm";

export type { OrgRole };

/**
 * Strict role power matrix: owner > maintainer > contributor > viewer.
 * Higher numerical weight indicates greater authority and access privileges.
 */
export const ROLE_HIERARCHY: Record<OrgRole, number> = {
  owner: 4,
  maintainer: 3,
  contributor: 2,
  viewer: 1,
} as const;

/**
 * Hexadecimal 8-4-4-4-12 UUID regular expression validator to prevent
 * malformed inputs from reaching the PostgreSQL driver query builder.
 */
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Validates if a string is a well-formed UUID.
 */
export function isValidUuid(val: unknown): val is string {
  return typeof val === "string" && UUID_REGEX.test(val);
}

/**
 * Evaluates whether `currentRole` satisfies `requiredRole` according to the hierarchy.
 * A user with a higher role implicitly possesses permissions of all lower roles.
 *
 * @param currentRole - The user's active role within the organization
 * @param requiredRole - The minimum role required to access the resource
 * @returns boolean - True if currentRole >= requiredRole in power matrix
 */
export function hasRequiredRole(currentRole: OrgRole, requiredRole: OrgRole): boolean {
  const currentWeight = ROLE_HIERARCHY[currentRole];
  const requiredWeight = ROLE_HIERARCHY[requiredRole];

  if (currentWeight === undefined || requiredWeight === undefined) {
    return false;
  }

  return currentWeight >= requiredWeight;
}

/**
 * Live database query to fetch a user's active role in a specific organization.
 * Queries PostgreSQL `org_memberships` directly to ensure real-time role state.
 *
 * @param userId - Database UUID of the user
 * @param orgId - Database UUID of the organization
 * @returns Promise<OrgRole | null> - The user's active role, or null if no membership exists / invalid input
 */
export async function getUserOrgRole(userId: string, orgId: string): Promise<OrgRole | null> {
  if (!isValidUuid(userId) || !isValidUuid(orgId)) {
    return null;
  }

  try {
    const [membership] = await db
      .select({ role: orgMemberships.role })
      .from(orgMemberships)
      .where(and(eq(orgMemberships.userId, userId), eq(orgMemberships.orgId, orgId)))
      .limit(1);

    if (!membership) {
      return null;
    }

    // Fail-closed: validate the DB role value against the canonical enum
    // (Task 33) rather than trusting an unchecked cast.
    const parsed = orgRoleZodSchema.safeParse(membership.role);
    return parsed.success ? parsed.data : null;
  } catch {
    // Fail-closed on database timeout, query error, or connection disruption
    return null;
  }
}

/**
 * Core RBAC authorization check.
 * Verifies if a user has sufficient permissions in an organization against the strict role hierarchy.
 *
 * @param userId - Database UUID of the user
 * @param orgId - Database UUID of the organization
 * @param requiredRole - Minimum role required ('owner' | 'maintainer' | 'contributor' | 'viewer')
 * @returns Promise<boolean> - True if authorized, false otherwise (fails closed)
 */
export async function checkPermission(
  userId: string,
  orgId: string,
  requiredRole: OrgRole
): Promise<boolean> {
  const currentRole = await getUserOrgRole(userId, orgId);

  if (!currentRole) {
    return false;
  }

  return hasRequiredRole(currentRole, requiredRole);
}

export * from "./api-middlewares";
