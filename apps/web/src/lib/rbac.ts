import { db, orgMemberships, type OrgRole } from "@/db";
import { orgRoleZodSchema } from "@/db";
import { eq } from "drizzle-orm";
import { getCache, invalidateCache, setCache } from "./redis-cache";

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
 * Task 36 permission matrix: Owner (all), Maintainer (approve+dispatch+configure),
 * Contributor (propose runs), Viewer (read-only). Hierarchy implies lower rights.
 */
export const ROLE_ACTIONS = {
  approve: "maintainer",
  dispatch: "maintainer",
  configure: "maintainer",
  propose: "contributor",
  read: "viewer",
} as const satisfies Record<string, OrgRole>;

export type OrgAction = keyof typeof ROLE_ACTIONS;

/** True if user's role covers the named action per Task 36 matrix. */
export function canPerformAction(currentRole: OrgRole, action: OrgAction): boolean {
  return hasRequiredRole(currentRole, ROLE_ACTIONS[action]);
}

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
 * Cache-aside wrapper around the user's organization memberships (Task 106).
 *
 * RBAC checks run on nearly every request; the full membership list is read
 * once per user into Redis (`user:{userId}:memberships`, 5-minute TTL) instead
 * of querying `org_memberships` per (user, org) pair. Redis failures fail open
 * to direct DB reads. Mutations that add/remove/re-role a member must call
 * {@link invalidateUserMembershipsCache} so access changes apply immediately.
 */
export interface UserMembership {
  orgId: string;
  role: OrgRole;
}

const MEMBERSHIPS_CACHE_TTL_SECONDS = 300;
// Safety bound on the per-user membership read (far above any realistic org count)
const MEMBERSHIPS_QUERY_LIMIT = 500;

export function membershipsCacheKey(userId: string): string {
  return `user:${userId}:memberships`;
}

/**
 * Blocking invalidation of a user's cached memberships.
 * Rethrows Redis failures so mutations can surface stale-permission risk.
 */
export async function invalidateUserMembershipsCache(userId: string): Promise<void> {
  if (!isValidUuid(userId)) return;
  await invalidateCache(membershipsCacheKey(userId));
}

/** Re-validates a deserialized cache payload before trusting it (corrupted/tampered values fall back to SQL). */
function isValidMembershipPayload(value: unknown): value is UserMembership[] {
  return (
    Array.isArray(value) &&
    value.every(
      (entry): entry is UserMembership =>
        typeof entry === "object" &&
        entry !== null &&
        isValidUuid((entry as UserMembership).orgId) &&
        orgRoleZodSchema.safeParse((entry as UserMembership).role).success
    )
  );
}

/**
 * Fetches all of a user's active organization memberships, serving repeat
 * reads from Redis with a 5-minute TTL. Rows whose role fails the canonical
 * enum are dropped (fail-closed), both from DB results and cached payloads.
 */
export async function getUserMemberships(userId: string): Promise<UserMembership[]> {
  if (!isValidUuid(userId)) {
    return [];
  }

  const key = membershipsCacheKey(userId);
  const cached = await getCache<UserMembership[]>(key);
  if (cached !== null && isValidMembershipPayload(cached)) {
    return cached;
  }

  const rows = await db
    .select({ orgId: orgMemberships.orgId, role: orgMemberships.role })
    .from(orgMemberships)
    .where(eq(orgMemberships.userId, userId))
    .limit(MEMBERSHIPS_QUERY_LIMIT);

  const memberships = rows.flatMap((row) => {
    const parsed = orgRoleZodSchema.safeParse(row.role);
    return parsed.success ? [{ orgId: row.orgId, role: parsed.data }] : [];
  });

  await setCache(key, memberships, MEMBERSHIPS_CACHE_TTL_SECONDS);
  return memberships;
}

/**
 * Live database query to fetch a user's active role in a specific organization.
 * Served from the cached membership list ({@link getUserMemberships}) to keep
 * the RBAC hot path off the primary database.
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
    const memberships = await getUserMemberships(userId);
    return memberships.find((m) => m.orgId === orgId)?.role ?? null;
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
