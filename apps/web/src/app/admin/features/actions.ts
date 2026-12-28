"use server";

import { setFeatureFlag, setOrgFeatureOverride } from "@/lib/features";

/** Updates the platform-wide default for a feature as a super admin. */
export async function toggleFeatureFlag(
  featureKey: string,
  isEnabled: boolean
): Promise<{ ok: boolean }> {
  return setFeatureFlag(featureKey, isEnabled);
}

/** Updates a single organization's feature override as a super admin. */
export async function toggleOrgFeatureOverride(
  featureKey: string,
  orgId: string,
  isEnabled: boolean
): Promise<{ ok: boolean }> {
  return setOrgFeatureOverride(featureKey, orgId, isEnabled);
}
