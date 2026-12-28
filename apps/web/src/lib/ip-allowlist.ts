import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, ipAllowlists, orgs } from "@/db";
import { getCache, invalidateCache, setCache } from "./redis-cache";
import { extractApiOrgId, extractDashboardSlug, isIpInAllowlist } from "./network-utils";
import { extractClientIp } from "./rate-limit";

const IP_ALLOWLIST_TTL_SECONDS = 300;
const ORG_ID_BY_SLUG_TTL_SECONDS = 300;

import { isValidUuid } from "./rbac";

export { isValidUuid };

export const NETWORK_DENIED_MESSAGE = "Forbidden: Network access denied for this organization";

export function orgIpAllowlistCacheKey(orgId: string): string {
  return `org:${orgId}:ips`;
}

export function orgIdBySlugCacheKey(slug: string): string {
  return `org-slug:${slug}:id`;
}

/** ponytail: slug renames don't exist today; 5-min TTL bounds any staleness */
export async function getOrgIdBySlug(slug: string): Promise<string | null> {
  const cached = await getCache<string>(orgIdBySlugCacheKey(slug));
  if (cached) return cached;
  const [row] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, slug)).limit(1);
  if (!row) return null;
  await setCache(orgIdBySlugCacheKey(slug), row.id, ORG_ID_BY_SLUG_TTL_SECONDS);
  return row.id;
}

/**
 * CIDR blocks enforcing an org's network restriction. Empty array = no
 * restriction. Cache-first so the proxy never pays a Postgres round trip.
 * Throws on DB failure — callers decide fail-open vs fail-closed.
 */
export async function getCachedIpAllowlist(orgId: string): Promise<string[]> {
  const cached = await getCache<string[]>(orgIpAllowlistCacheKey(orgId));
  if (Array.isArray(cached)) return cached;
  const rows = await db
    .select({ cidrBlock: ipAllowlists.cidrBlock })
    .from(ipAllowlists)
    .where(eq(ipAllowlists.orgId, orgId));
  const cidrs = rows.map((r) => r.cidrBlock);
  await setCache(orgIpAllowlistCacheKey(orgId), cidrs, IP_ALLOWLIST_TTL_SECONDS);
  return cidrs;
}

/** Blocking invalidation — rethrows on Redis failure (stale rules are unsafe). */
export async function invalidateOrgIpAllowlistCache(orgId: string): Promise<void> {
  await invalidateCache(orgIpAllowlistCacheKey(orgId));
}

/**
 * Spec guard: before the very first rule exists, the saver's current IP must
 * be inside it, otherwise saving would instantly lock them out of the org.
 */
export function selfLockoutError(
  existingRuleCount: number,
  clientIp: string,
  newCidr: string
): string | null {
  if (existingRuleCount > 0) return null;
  if (isIpInAllowlist(clientIp, [newCidr])) return null;
  return `Your current IP address (${clientIp}) is outside ${newCidr}. Saving this rule first would lock you out of this organization.`;
}

async function isOrgNetworkDenied(req: NextRequest, orgId: string): Promise<boolean> {
  const cidrs = await getCachedIpAllowlist(orgId);
  return cidrs.length > 0 && !isIpInAllowlist(extractClientIp(req), cidrs);
}

/** Enforces the network policy after a route establishes membership in the resource's org. */
export async function enforceOrgIpAllowlist(
  req: NextRequest,
  orgId: string
): Promise<NextResponse<{ error: string }> | null> {
  try {
    if (!(await isOrgNetworkDenied(req, orgId))) return null;
  } catch (error) {
    console.error("[IP allowlist] Failed to evaluate organization network policy", {
      orgId,
      error,
    });
  }
  return NextResponse.json({ error: NETWORK_DENIED_MESSAGE }, { status: 403 });
}

/**
 * Proxy-layer enforcement (Task 119). True when the request targets a tenant
 * route (/dashboard/{slug}/* or /api/orgs/{orgId}/*) whose organization has
 * IP allowlist rules and the caller's address is outside all of them.
 *
 * Fail-open by design: infrastructure errors never brick tenant access.
 */
export async function isNetworkDenied(req: NextRequest): Promise<boolean> {
  try {
    const { pathname } = req.nextUrl;
    const directOrgId = extractApiOrgId(pathname);
    let orgId: string | null = directOrgId;

    if (!orgId) {
      const slug = extractDashboardSlug(pathname);
      if (!slug) return false; // non-tenant path — unaffected by org rules
      orgId = await getOrgIdBySlug(slug);
    }
    if (!orgId || !isValidUuid(orgId)) return false;

    return await isOrgNetworkDenied(req, orgId);
  } catch {
    return false;
  }
}
