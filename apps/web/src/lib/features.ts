import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { featureFlags, orgFeatureOverrides } from "@/db";

/**
 * Feature Preview flags (Task 92).
 *
 * Resolution order for `isFeatureEnabled(featureKey, orgId?)`:
 *   1. Per-org override (`org_feature_overrides`) when orgId is provided
 *   2. Global flag (`feature_flags`)
 *   3. Default: disabled
 *
 * Fail-closed contract: any database error resolves to `false`, so a store
 * outage never silently enables unreleased features. Unknown keys are logged
 * and treated as disabled.
 */

const CACHE_TTL_MS = 30_000;

interface CachedFlag {
  value: boolean;
  cachedAt: number;
}

const flagCache = new Map<string, CachedFlag>();

function cacheId(featureKey: string, orgId?: string): string {
  return `${featureKey}:${orgId ?? "global"}`;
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

export async function isFeatureEnabled(featureKey: string, orgId?: string): Promise<boolean> {
  const id = cacheId(featureKey, orgId);
  const cached = flagCache.get(id);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return cached.value;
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
}
