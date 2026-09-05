/**
 * Shared in-memory Redis mocks for Phase 1b integration tests (Task 158).
 *
 * Covers both Redis-backed subsystems without live network:
 * - Rate limiting (`@/lib/rate-limit`): needs `{ status, connect, eval }`.
 * - Webhook dedup (`@/lib/webhook-dedup`): needs `{ status, connect, get, set, del }`.
 *
 * Usage:
 *   import { installRedisMocks, resetRedisMocks } from "../setup/redis-mock";
 *   beforeEach(() => { resetRedisMocks(); installRedisMocks(); });
 *   afterEach(() => { resetRedisMocks(); });
 */

import { setRedisClientForTesting as setRateLimitRedis } from "@/lib/rate-limit";
import { setWebhookDedupRedisClientForTesting as setDedupRedis } from "@/lib/webhook-dedup";

type Store = Map<string, { value: string; expiresAt: number | null }>;

function createStore(): Store {
  return new Map();
}

const rateLimitStore: Store = createStore();
const dedupStore: Store = createStore();

function isExpired(entry: { expiresAt: number | null }): boolean {
  return entry.expiresAt !== null && Date.now() > entry.expiresAt;
}

/** In-memory stand-in for the rate-limit Redis client (atomic eval). */
export function createMockRateLimitRedis() {
  return {
    status: "ready",
    connect: async () => {},
    eval: async (...args: unknown[]): Promise<[number, number, number, number, number]> => {
      // Mirror checkInMemoryMulti semantics loosely: always allow with full bucket.
      // Tests needing 429s use resetRateLimitStore() + real in-memory path instead.
      void args;
      return [1, 59, 0, Math.ceil(Date.now() / 1000) + 60, 0];
    },
    __store: rateLimitStore,
  };
}

/** In-memory stand-in for the webhook-dedup Redis client (SET NX semantics). */
export function createMockDedupRedis() {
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

/** Install both mocks (rate-limit intentionally left null -> in-memory path). */
export function installRedisMocks(): void {
  // Rate limiting: use the real in-memory token bucket (deterministic, no eval mock).
  setRateLimitRedis(null);
  setDedupRedis(createMockDedupRedis() as never);
}

/** Clear stores + detach mock clients. */
export function resetRedisMocks(): void {
  rateLimitStore.clear();
  dedupStore.clear();
  setRateLimitRedis(null);
  setDedupRedis(null);
}
