import { eq } from "drizzle-orm";
import { db, orgs } from "@/db";
import { decrypt, encrypt } from "./encryption";

/** Monthly LLM spend caps (USD) per plan tier. Free gets no virtual key. */
export const PLAN_LLM_BUDGETS: Record<string, number> = {
  free: 0,
  pro: 50,
  enterprise: 500,
};

export function budgetForPlan(plan?: string | null): number {
  if (!plan) return 0;
  return PLAN_LLM_BUDGETS[plan.toLowerCase()] ?? 0;
}

function litellmBase(): string {
  return (process.env.LITELLM_PROXY_URL || "http://localhost:4000").replace(/\/$/, "");
}

function masterKey(): string {
  return process.env.LITELLM_MASTER_KEY || "";
}

/**
 * Provision (or rotate) a LiteLLM virtual key for an org.
 * key_alias = orgId so spend attribution is native; 30d duration.
 * Stores only the AES-GCM encrypted key + key id on orgs.
 */
export async function provisionOrgKey(
  orgId: string,
  plan?: string | null
): Promise<{ keyId: string } | null> {
  const budget = budgetForPlan(plan);
  if (budget <= 0 || !masterKey()) return null;
  // Revoke any prior key first (idempotent rotation).
  await revokeOrgKey(orgId).catch(() => undefined);
  const res = await fetch(`${litellmBase()}/key/generate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${masterKey()}`,
    },
    body: JSON.stringify({
      key_alias: orgId,
      max_budget: budget,
      budget_duration: "30d",
      metadata: { org_id: orgId },
    }),
  });
  if (!res.ok) throw new Error(`LiteLLM key/generate failed: ${res.status}`);
  const data = (await res.json()) as { key?: string; key_id?: string; key_name?: string };
  const rawKey = data.key;
  const keyId = data.key_id || data.key_name || "";
  if (!rawKey) throw new Error("LiteLLM key/generate returned no key");
  await db
    .update(orgs)
    .set({
      litellmKeyId: keyId || null,
      litellmKeyEncrypted: encrypt(rawKey),
      updatedAt: new Date(),
    })
    .where(eq(orgs.id, orgId));
  return { keyId };
}

/** Delete the org's virtual key from LiteLLM + clear stored columns. */
export async function revokeOrgKey(orgId: string): Promise<void> {
  const rows = await db
    .select({ keyId: orgs.litellmKeyId })
    .from(orgs)
    .where(eq(orgs.id, orgId))
    .limit(1);
  const keyId = rows[0]?.keyId;
  if (keyId && masterKey()) {
    await fetch(`${litellmBase()}/key/delete`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${masterKey()}`,
      },
      body: JSON.stringify({ keys: [keyId] }),
    }).catch(() => undefined);
  }
  await db
    .update(orgs)
    .set({ litellmKeyId: null, litellmKeyEncrypted: null, updatedAt: new Date() })
    .where(eq(orgs.id, orgId));
}

/** Decrypt the stored virtual key for an org (server-side only). */
export async function getDecryptedOrgKey(orgId: string): Promise<string | null> {
  const rows = await db
    .select({ enc: orgs.litellmKeyEncrypted })
    .from(orgs)
    .where(eq(orgs.id, orgId))
    .limit(1);
  const enc = rows[0]?.enc;
  if (!enc) return null;
  try {
    return decrypt(enc) || null;
  } catch {
    return null;
  }
}
