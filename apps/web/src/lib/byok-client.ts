/**
 * BYOK key access via the FastAPI internal endpoint (Task 112-114).
 * Keys live in Vault; the API server is the only process that touches them.
 * Read results are cached in-process for 300s to keep the LLM hot path cheap.
 */

import { getInternalApiSecret } from "./internal-auth";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/+$/, "");

export type ByokProvider = "anthropic" | "openai";

const CACHE_TTL_MS = 300_000;

type CacheEntry = { value: string | null; expiresAt: number };

const cache = new Map<string, CacheEntry>();

export function clearByokCache(orgId?: string) {
  if (!orgId) {
    cache.clear();
    return;
  }
  for (const k of cache.keys()) {
    if (k.startsWith(`${orgId}:`)) cache.delete(k);
  }
}

/** Returns the tenant's provider key, or null when not configured. */
export async function getByokKey(orgId: string, provider: ByokProvider): Promise<string | null> {
  const secret = getInternalApiSecret();
  if (!secret) return null;

  const cacheKey = `${orgId}:${provider}`;
  const hit = cache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) return hit.value;

  try {
    const res = await fetch(`${API_BASE}/api/internal/byok/${orgId}/${provider}`, {
      headers: { "X-Internal-Secret": secret },
      cache: "no-store",
    });
    if (!res.ok) {
      cache.set(cacheKey, { value: null, expiresAt: Date.now() + CACHE_TTL_MS });
      return null;
    }
    const data = (await res.json()) as { configured?: boolean; api_key?: string | null };
    const value = data.configured && data.api_key ? data.api_key : null;
    cache.set(cacheKey, { value, expiresAt: Date.now() + CACHE_TTL_MS });
    return value;
  } catch {
    return null;
  }
}

/** Stores a tenant key in Vault through the API server. */
export async function putByokKey(
  orgId: string,
  provider: ByokProvider,
  apiKey: string
): Promise<boolean> {
  const secret = getInternalApiSecret();
  if (!secret) return false;

  try {
    const res = await fetch(`${API_BASE}/api/internal/byok/${orgId}/${provider}`, {
      method: "PUT",
      headers: { "X-Internal-Secret": secret, "Content-Type": "application/json" },
      body: JSON.stringify({ api_key: apiKey }),
    });
    if (res.ok) clearByokCache(orgId);
    return res.ok;
  } catch {
    return false;
  }
}

/** Removes a tenant key from Vault through the API server. */
export async function deleteByokKey(orgId: string, provider: ByokProvider): Promise<boolean> {
  const secret = getInternalApiSecret();
  if (!secret) return false;

  try {
    const res = await fetch(`${API_BASE}/api/internal/byok/${orgId}/${provider}`, {
      method: "DELETE",
      headers: { "X-Internal-Secret": secret },
    });
    if (res.ok) clearByokCache(orgId);
    return res.ok;
  } catch {
    return false;
  }
}
