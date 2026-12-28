"use server";

import { z } from "zod";
import { requireSuperAdmin } from "@/lib/auth-utils";
import { setFeatureFlag, setOrgFeatureOverride } from "@/lib/features";

const featureToggle = z.object({
  featureKey: z.string().trim().min(1).max(64),
  isEnabled: z.boolean(),
});
const orgFeatureToggle = featureToggle.extend({ orgId: z.string().uuid() });

/** Updates the platform-wide default for a feature as a super admin. */
export async function toggleFeatureFlag(
  featureKey: string,
  isEnabled: boolean
): Promise<{ ok: boolean }> {
  const session = await requireSuperAdmin().catch(() => null);
  if (!session) return { ok: false };

  const toggle = featureToggle.safeParse({ featureKey, isEnabled });
  if (!toggle.success) return { ok: false };
  await setFeatureFlag(toggle.data.featureKey, toggle.data.isEnabled);
  return { ok: true };
}

/** Updates a single organization's feature override as a super admin. */
export async function toggleOrgFeatureOverride(
  featureKey: string,
  orgId: string,
  isEnabled: boolean
): Promise<{ ok: boolean }> {
  const session = await requireSuperAdmin().catch(() => null);
  if (!session) return { ok: false };

  const toggle = orgFeatureToggle.safeParse({ featureKey, orgId, isEnabled });
  if (!toggle.success) return { ok: false };
  await setOrgFeatureOverride(toggle.data.featureKey, toggle.data.orgId, toggle.data.isEnabled);
  return { ok: true };
}
