/**
 * Shared in-memory Redis mocks for Phase 1b integration tests (Task 158).
 *
 * Uses the in-memory rate limiter and simulates Redis SET NX for webhook dedup.
 */

import { afterEach, beforeEach } from "bun:test";
import { resetRateLimitStore, setRedisClientForTesting } from "@/lib/rate-limit";
import { setWebhookDedupRedisClientForTesting as setDedupRedis } from "@/lib/webhook-dedup";

type Store = Map<string, { value: string; expiresAt: number | null }>;

function isExpired(entry: { expiresAt: number | null }): boolean {
  return entry.expiresAt !== null && Date.now() > entry.expiresAt;
}

/** In-memory stand-in for the webhook-dedup Redis client (SET NX semantics). */
function createMockDedupRedis() {
  const dedupStore: Store = new Map();
  return {
    status: "ready",
    connect: async () => {},
    get: async (key: string): Promise<string | null> => {
      const entry = dedupStore.get(key);
      if (!entry) return null;
      if (isExpired(entry)) {
        dedupStore.delete(key);
        return null;
      }
      return entry.value;
    },
    set: async (
      key: string,
      value: string,
      _mode?: string,
      duration?: number,
      flag?: string
    ): Promise<string | null> => {
      const existing = dedupStore.get(key);
      if (existing && !isExpired(existing)) {
        if (flag === "NX") return null; // already claimed -> race loser
      }
      dedupStore.set(key, {
        value,
        expiresAt: typeof duration === "number" ? Date.now() + duration * 1000 : null,
      });
      return "OK";
    },
    del: async (...keys: string[]): Promise<number> => {
      let removed = 0;
      for (const key of keys) {
        if (dedupStore.delete(key)) removed += 1;
      }
      return removed;
    },
  };
}

/** Keeps route integration tests off the Redis network while exercising both stores. */
export function mockRedisForRouteTests(): void {
  const previous = process.env.DISABLE_REDIS_RATE_LIMIT;

  beforeEach(() => {
    process.env.DISABLE_REDIS_RATE_LIMIT = "true";
    setRedisClientForTesting(null);
    resetRateLimitStore();
    setDedupRedis(createMockDedupRedis());
  });

  afterEach(() => {
    if (previous === undefined) delete process.env.DISABLE_REDIS_RATE_LIMIT;
    else process.env.DISABLE_REDIS_RATE_LIMIT = previous;
    resetRateLimitStore();
    setDedupRedis(null);
  });
}
