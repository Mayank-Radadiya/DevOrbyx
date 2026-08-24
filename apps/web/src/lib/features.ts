import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { featureFlags, orgFeatureOverrides } from "@/db";
import { getCache, invalidateCache, invalidateCachePrefix, setCache } from "./redis-cache";

/**
 * Feature Preview flags (Task 92).
 *
 * Resolution order for `isFeatureEnabled(featureKey, orgId?)`:
 *   0. Process-local cache (30s) for hot repeat reads
 *   1. Shared Redis org-level snapshot (`org:{orgId|global}:features`, 15-min
 *      TTL, Task 106) so cross-instance reads skip SQL
 *   2. Per-org override (`org_feature_overrides`) when orgId is provided
 *   3. Global flag (`feature_flags`)
 *   4. Default: disabled
 *
 * Fail-closed contract: any database error resolves to `false`, so a store
 * outage never silently enables unreleased features. Unknown keys are logged
 * and treated as disabled. Redis errors fail open to the database path.
 */

const CACHE_TTL_MS = 30_000;
const REDIS_FLAGS_TTL_SECONDS = 900;

interface CachedFlag {
  value: boolean;
  cachedAt: number;
}

const flagCache = new Map<string, CachedFlag>();

function cacheId(featureKey: string, orgId?: string): string {
  return `${featureKey}:${orgId ?? "global"}`;
}

/** Shared Redis snapshot of flags already resolved for this org (lazily populated). */
function featuresCacheKey(orgId?: string): string {
  return `org:${orgId ?? "global"}:features`;
}

/** Reset the in-memory flag cache (used by tests and toggles). */
export function resetFeatureFlagCache(featureKey?: string): void {
  if (featureKey === undefined) {
    flagCache.clear();
    return;
  }
  const prefix = `${featureKey}:`;
  for (const id of flagCache.keys()) {
    if (id.startsWith(prefix)) {
      flagCache.delete(id);
    }
  }
}

/**
 * Best-effort invalidation of the shared Redis snapshots.
 *
 * Unlike membership invalidation (security-critical, blocking), a missed flag
 * invalidation only risks a ≤15-min stale feature value, so failures are
 * logged as critical alerts instead of failing the mutation.
 */
async function invalidateRedisFlagCaches(orgId?: string): Promise<void> {
  try {
    if (orgId) {
      await invalidateCache(featuresCacheKey(orgId));
    } else {
      // ponytail: prefix sweep also nukes future org:* cache keys; scope to a
      // dedicated "features:" namespace if more org-level caches appear
      await invalidateCachePrefix("org:");
    }
  } catch (error) {
    console.error(
      `[Features] CRITICAL: Redis flag-cache invalidation failed (stale flags possible):`,
      error instanceof Error ? error.message : error
    );
  }
}

export async function isFeatureEnabled(featureKey: string, orgId?: string): Promise<boolean> {
  const id = cacheId(featureKey, orgId);
  const cached = flagCache.get(id);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return cached.value;
  }

  // L2: shared Redis snapshot before touching SQL (fail open to DB on error)
  const redisKey = featuresCacheKey(orgId);
  const storedFlags = await getCache<Record<string, boolean>>(redisKey);
  const storedValue = storedFlags?.[featureKey];
  if (typeof storedValue === "boolean") {
    flagCache.set(id, { value: storedValue, cachedAt: Date.now() });
    return storedValue;
  }

  let value = false;
  try {
    if (orgId) {
      const overrides = await db
        .select({ isEnabled: orgFeatureOverrides.isEnabled })
        .from(orgFeatureOverrides)
        .where(
          and(eq(orgFeatureOverrides.featureKey, featureKey), eq(orgFeatureOverrides.orgId, orgId))
        )
        .limit(1);
      if (overrides.length > 0) {
        value = overrides[0].isEnabled;
      } else {
        value = await getGlobalFlag(featureKey);
      }
    } else {
      value = await getGlobalFlag(featureKey);
    }

    // Write back into the org snapshot so sibling instances skip SQL too
    await setCache(
      redisKey,
      {
        ...(storedFlags && typeof storedFlags === "object" ? storedFlags : {}),
        [featureKey]: value,
      },
      REDIS_FLAGS_TTL_SECONDS
    );
  } catch (error) {
    // Fail-closed: a store outage must never enable unreleased features.
    console.error(`[Features] Lookup failed for "${featureKey}":`, error);
    value = false;
  }

  flagCache.set(id, { value, cachedAt: Date.now() });
  return value;
}

async function getGlobalFlag(featureKey: string): Promise<boolean> {
  const rows = await db
    .select({ isEnabled: featureFlags.isEnabled })
    .from(featureFlags)
    .where(eq(featureFlags.key, featureKey))
    .limit(1);
  if (rows.length === 0) {
    console.warn(`[Features] Unknown feature flag: ${featureKey}`);
    return false;
  }
  return rows[0].isEnabled;
}

export async function setFeatureFlag(
  featureKey: string,
  isEnabled: boolean,
  description?: string | null
): Promise<void> {
  await db
    .insert(featureFlags)
    .values({
      key: featureKey,
      isEnabled,
      ...(description !== undefined ? { description } : {}),
    })
    .onConflictDoUpdate({
      target: featureFlags.key,
      set: { isEnabled },
    });
  resetFeatureFlagCache(featureKey);
  // A global flip changes what every org resolves to, so clear all snapshots
  await invalidateRedisFlagCaches();
}

export async function setOrgFeatureOverride(
  featureKey: string,
  orgId: string,
  isEnabled: boolean
): Promise<void> {
  await db
    .insert(orgFeatureOverrides)
    .values({ featureKey, orgId, isEnabled })
    .onConflictDoUpdate({
      target: [orgFeatureOverrides.orgId, orgFeatureOverrides.featureKey],
      set: { isEnabled },
    });
  resetFeatureFlagCache(featureKey);
  await invalidateRedisFlagCaches(orgId);
}
