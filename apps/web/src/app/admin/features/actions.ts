"use server";

import { eq } from "drizzle-orm";
import { db, orgMemberships } from "@/db";
import { getServerSession } from "@/lib/auth";
import { setFeatureFlag, setOrgFeatureOverride } from "@/lib/features";

/**
 * Server actions backing the internal Feature Preview admin UI.
 * Both re-verify the caller is an owner of at least one organization —
 * the same gate as the page render (defense in depth).
 */

async function requireOwnerSession(): Promise<string | null> {
  const session = await getServerSession();
  if (!session?.user?.id) return null;
  const memberships = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(eq(orgMemberships.userId, session.user.id));
  if (!memberships.some((m) => m.role === "owner")) return null;
  return session.user.id;
}

export async function toggleFeatureFlag(
  featureKey: string,
  isEnabled: boolean
): Promise<{ ok: boolean }> {
  if (!(await requireOwnerSession())) {
    return { ok: false };
  }
  await setFeatureFlag(featureKey, isEnabled);
  return { ok: true };
}

export async function toggleOrgFeatureOverride(
  featureKey: string,
  orgId: string,
  isEnabled: boolean
): Promise<{ ok: boolean }> {
  if (!(await requireOwnerSession())) {
    return { ok: false };
  }
  await setOrgFeatureOverride(featureKey, orgId, isEnabled);
  return { ok: true };
}
