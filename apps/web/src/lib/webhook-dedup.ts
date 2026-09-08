import { Redis } from "ioredis";
import crypto from "node:crypto";

/**
 * Webhook Deduplication Utility (Task 154).
 *
 * Prevents redundant operations and duplicate AI runs caused by GitHub webhook re-deliveries.
 *
 * Contract & Guarantees:
 * 1. Fast Checking: Checks Redis for existing delivery IDs (`webhook:delivery:<ID>`) before
 *    processing payload or enqueueing background Temporal jobs.
 * 2. Atomic Acquisition: Uses `SET key value EX seconds NX` to avoid race conditions when
 *    GitHub fires concurrent deliveries for the exact same event.
 * 3. Fail-Open Resilience: If Redis is unreachable, errors are logged and webhooks are allowed
 *    to process rather than dropping critical repository events.
 * 4. Deterministic Fallback: If `x-github-delivery` header is missing, derives a SHA-256 hash
 *    of the raw request body as the deduplication key.
 * 5. Expiring TTL: Stores delivery IDs with a TTL (default 4d / 345600s) to cover
 *    GitHub's 3-day redelivery window plus buffer, keeping memory bounded.
 */

export const DEFAULT_WEBHOOK_DEDUP_TTL_SECONDS = 345600; // 4 days (covers GitHub 3-day redelivery window)
export const WEBHOOK_DEDUP_PREFIX = "webhook:delivery:";
const REDIS_TIMEOUT_MS = 200;

export interface WebhookDedupRedisClient {
  get(key: string): Promise<string | null>;
  set(
    key: string,
    value: string,
    mode?: string,
    duration?: number,
    flag?: string
  ): Promise<string | null | unknown>;
  del?(...keys: string[]): Promise<unknown>;
  status?: string;
  connect?(): Promise<void>;
}

let redisClient: WebhookDedupRedisClient | null = null;
let redisInitialized = false;

/**
 * Sets a custom Redis client for testing.
 */
export function setWebhookDedupRedisClientForTesting(client: WebhookDedupRedisClient | null): void {
  redisClient = client;
  redisInitialized = client !== null;
}

/**
 * Lazily retrieves or initializes a shared Redis client instance.
 */
export function getWebhookDedupRedisClient(): WebhookDedupRedisClient | null {
  if (redisClient !== null) {
    return redisClient;
  }

  if (process.env.DISABLE_REDIS_DEDUP === "true" || process.env.DISABLE_WEBHOOK_DEDUP === "true") {
    return null;
  }

  // In test environment, default to no client unless explicitly provided
  if (process.env.NODE_ENV === "test" && !process.env.TEST_WITH_REDIS) {
    return null;
  }

  if (!redisInitialized) {
    const url = process.env.REDIS_URL || "redis://localhost:6379";
    try {
      redisClient = new Redis(url, {
        connectTimeout: 500,
        lazyConnect: true,
        maxRetriesPerRequest: 0,
        enableOfflineQueue: false,
        retryStrategy: () => null,
      }) as unknown as WebhookDedupRedisClient;

      (redisClient as unknown as Redis).on("error", () => {
        // Suppress noisy unhandled errors; deduplication fails open cleanly
      });
    } catch {
      redisClient = null;
    }
    redisInitialized = true;
  }

  return redisClient;
}

async function ensureConnected(client: WebhookDedupRedisClient): Promise<void> {
  const status = client.status;
  if (
    status !== undefined &&
    status !== "ready" &&
    status !== "connecting" &&
    status !== "connect" &&
    typeof client.connect === "function"
  ) {
    await client.connect();
  }
}

/**
 * Returns the Redis key formatted for the delivery ID.
 */
export function getWebhookDedupKey(deliveryId: string): string {
  return `${WEBHOOK_DEDUP_PREFIX}${deliveryId}`;
}

/**
 * Extracts the delivery ID from the `x-github-delivery` header or generates a
 * deterministic SHA-256 hash of the raw body as fallback.
 */
export function deriveWebhookDeliveryId(
  deliveryHeader: string | null | undefined,
  rawBody: string
): string {
  const trimmed = deliveryHeader?.trim();
  if (trimmed && trimmed !== "none") {
    return trimmed;
  }
  const hash = crypto
    .createHash("sha256")
    .update(rawBody || "", "utf-8")
    .digest("hex");
  return `body_sha256_${hash}`;
}

/**
 * Checks if a webhook delivery ID has already been recorded in Redis.
 * Fail-open: returns false on error so valid events are not dropped.
 */
export async function isWebhookDeliveryProcessed(deliveryId: string): Promise<boolean> {
  const client = getWebhookDedupRedisClient();
  if (!client) {
    return false;
  }

  const key = getWebhookDedupKey(deliveryId);
  try {
    const checkOp = async (): Promise<boolean> => {
      await ensureConnected(client);
      const raw = await client.get(key);
      return raw !== null && raw !== undefined;
    };

    const timeoutOp = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Redis webhook dedup check timed out")), REDIS_TIMEOUT_MS)
    );

    return await Promise.race([checkOp(), timeoutOp]);
  } catch (error) {
    console.warn(
      `[WebhookDedup] Redis check failed for "${key}" (failing open):`,
      error instanceof Error ? error.message : error
    );
    return false;
  }
}

/**
 * Atomically attempts to acquire/claim a webhook delivery ID using Redis SET ... EX ... NX.
 *
 * Returns:
 * - `true` if this is the first attempt (claim acquired or fail-open).
 * - `false` if already claimed / processed by a concurrent request.
 */
export async function tryAcquireWebhookDelivery(
  deliveryId: string,
  ttlSeconds: number = DEFAULT_WEBHOOK_DEDUP_TTL_SECONDS
): Promise<boolean> {
  const client = getWebhookDedupRedisClient();
  if (!client) {
    return true; // Fail-open
  }

  const key = getWebhookDedupKey(deliveryId);
  try {
    const acquireOp = async (): Promise<boolean> => {
      await ensureConnected(client);

      // Attempt atomic SET key value EX ttl NX
      try {
        const res = await client.set(key, new Date().toISOString(), "EX", ttlSeconds, "NX");
        if (res !== undefined) {
          return res === "OK" || res === true;
        }
      } catch {
        // Fallback to get + set if mock doesn't support NX arguments
      }

      const existing = await client.get(key);
      if (existing !== null && existing !== undefined) {
        return false;
      }
      await client.set(key, new Date().toISOString(), "EX", ttlSeconds);
      return true;
    };

    const timeoutOp = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Redis webhook dedup acquire timed out")), REDIS_TIMEOUT_MS)
    );

    return await Promise.race([acquireOp(), timeoutOp]);
  } catch (error) {
    console.warn(
      `[WebhookDedup] Redis acquire failed for "${key}" (failing open):`,
      error instanceof Error ? error.message : error
    );
    return true; // Fail-open
  }
}

/**
 * Stores or refreshes a webhook delivery ID in Redis with an expiration TTL.
 * Fails open by logging errors and resolving cleanly.
 */
export async function recordWebhookDelivery(
  deliveryId: string,
  ttlSeconds: number = DEFAULT_WEBHOOK_DEDUP_TTL_SECONDS
): Promise<void> {
  const client = getWebhookDedupRedisClient();
  if (!client) return;

  const key = getWebhookDedupKey(deliveryId);
  try {
    const recordOp = async (): Promise<void> => {
      await ensureConnected(client);
      await client.set(key, new Date().toISOString(), "EX", ttlSeconds);
    };

    const timeoutOp = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Redis webhook dedup record timed out")), REDIS_TIMEOUT_MS)
    );

    await Promise.race([recordOp(), timeoutOp]);
  } catch (error) {
    console.warn(
      `[WebhookDedup] Redis record failed for "${key}":`,
      error instanceof Error ? error.message : error
    );
  }
}

/**
 * Releases a delivery claim (e.g. if signature validation or JSON parsing fails).
 */
export async function releaseWebhookDelivery(deliveryId: string): Promise<void> {
  const client = getWebhookDedupRedisClient();
  if (!client || typeof client.del !== "function") return;

  const key = getWebhookDedupKey(deliveryId);
  try {
    await ensureConnected(client);
    await client.del(key);
  } catch (error) {
    console.warn(
      `[WebhookDedup] Redis release failed for "${key}":`,
      error instanceof Error ? error.message : error
    );
  }
}
