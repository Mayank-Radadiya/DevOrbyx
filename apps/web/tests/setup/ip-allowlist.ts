import { afterEach, beforeEach } from "bun:test";
import { orgIpAllowlistCacheKey } from "@/lib/ip-allowlist";
import { setCacheRedisClientForTesting } from "@/lib/redis-cache";

/** Provides an unrestricted org to route tests that exercise other behavior. */
export function useEmptyIpAllowlist(orgId: string): void {
  const allowlistKey = orgIpAllowlistCacheKey(orgId);
  beforeEach(() => {
    setCacheRedisClientForTesting({
      get: async (key) => (key === allowlistKey ? "[]" : null),
      set: async () => {},
      del: async () => 0,
      scan: async () => ["0", []],
    });
  });
  afterEach(() => setCacheRedisClientForTesting(null));
}
