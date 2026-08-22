import { Redis } from "ioredis";
import { type NextRequest } from "next/server";

export interface RateLimitTierConfig {
  capacity: number;
  refillRate: number; // tokens per second
  windowSeconds: number;
}

export const RATE_LIMIT_TIERS: Record<"general" | "sensitive", RateLimitTierConfig> = {
  general: {
    capacity: 60,
    refillRate: 1, // 60 requests per 60s = 1 token/sec
    windowSeconds: 60,
  },
  sensitive: {
    capacity: 5,
    refillRate: 5 / 60, // 5 requests per 60s = 0.0833 tokens/sec
    windowSeconds: 60,
  },
};

export type RateLimitTier = keyof typeof RATE_LIMIT_TIERS;

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  reset: number; // Unix epoch seconds when bucket is refilled or next token is available
  retryAfter: number; // Seconds until next request is allowed (0 if allowed)
  failedOpen?: boolean;
}

export interface CheckRateLimitOptions {
  cost?: number;
  now?: number; // Epoch ms for deterministic testing
}

// In-memory bucket state for fallback / test environments
interface InMemoryBucket {
  tokens: number;
  lastRefill: number; // Epoch ms
}

const inMemoryStore = new Map<string, InMemoryBucket>();

/**
 * Resets the in-memory token bucket store (useful in unit tests).
 */
export function resetRateLimitStore(): void {
  inMemoryStore.clear();
}

let redisClient: Redis | null = null;
let redisInitialized = false;

/**
 * Sets a custom Redis client (used for testing fail-open and Redis logic).
 */
export function setRedisClientForTesting(client: Redis | null): void {
  redisClient = client;
  redisInitialized = client !== null;
}

/**
 * Lazily retrieves or initializes a shared Redis client instance.
 * Configured with aggressive timeouts to ensure middleware remains fast (<50ms).
 */
export function getRedisClient(): Redis | null {
  if (redisClient !== null) {
    return redisClient;
  }

  if (process.env.DISABLE_REDIS_RATE_LIMIT === "true") {
    return null;
  }

  // In test environment, default to in-memory unless explicitly provided
  if (process.env.NODE_ENV === "test" && !process.env.REDIS_URL && !process.env.TEST_WITH_REDIS) {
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
      });

      redisClient.on("error", () => {
        // Suppress noisy unhandled errors so fail-open succeeds cleanly
      });
    } catch {
      redisClient = null;
    }
    redisInitialized = true;
  }

  return redisClient;
}

/**
 * Closes the shared Redis client connection (for cleanup).
 */
export async function closeRedisClient(): Promise<void> {
  if (redisClient) {
    try {
      await redisClient.quit();
    } catch {
      // ignore
    }
    redisClient = null;
    redisInitialized = false;
  }
}

/**
 * Redis Lua script to perform atomic token bucket evaluation.
 * KEYS[1] = bucket key
 * ARGV[1] = capacity
 * ARGV[2] = refill_rate_per_sec
 * ARGV[3] = now_sec (float)
 * ARGV[4] = cost
 * ARGV[5] = key_ttl_sec
 * Returns: { allowed (1 or 0), remaining_tokens, retry_after_sec, reset_epoch_sec }
 */
const REDIS_TOKEN_BUCKET_LUA = `
local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local refill_rate = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local cost = tonumber(ARGV[4])
local ttl = tonumber(ARGV[5])

local data = redis.call('HMGET', key, 'tokens', 'last_refill')
local tokens = tonumber(data[1])
local last_refill = tonumber(data[2])

if not tokens or not last_refill then
  tokens = capacity
  last_refill = now
else
  local delta = math.max(0, now - last_refill)
  tokens = math.min(capacity, tokens + (delta * refill_rate))
  last_refill = now
end

local allowed = 0
local retry_after = 0

if tokens >= cost then
  tokens = tokens - cost
  allowed = 1
else
  local needed = cost - tokens
  retry_after = math.ceil(needed / refill_rate)
  if retry_after < 1 then retry_after = 1 end
end

redis.call('HMSET', key, 'tokens', tostring(tokens), 'last_refill', tostring(last_refill))
redis.call('EXPIRE', key, ttl)

local remaining = math.floor(tokens)
local reset = math.ceil(now + math.max(0, (capacity - tokens) / refill_rate))

return { allowed, remaining, retry_after, reset }
`;

/**
 * Executes token bucket algorithm using in-memory store.
 */
function checkInMemory(
  key: string,
  config: RateLimitTierConfig,
  cost: number,
  nowMs: number
): RateLimitResult {
  const nowSec = nowMs / 1000;
  let bucket = inMemoryStore.get(key);

  if (!bucket) {
    bucket = {
      tokens: config.capacity,
      lastRefill: nowMs,
    };
  } else {
    const deltaSec = Math.max(0, (nowMs - bucket.lastRefill) / 1000);
    bucket.tokens = Math.min(config.capacity, bucket.tokens + deltaSec * config.refillRate);
    bucket.lastRefill = nowMs;
  }

  let allowed = false;
  let retryAfter = 0;

  if (bucket.tokens >= cost) {
    bucket.tokens -= cost;
    allowed = true;
  } else {
    const needed = cost - bucket.tokens;
    retryAfter = Math.ceil(needed / config.refillRate);
    if (retryAfter < 1) retryAfter = 1;
  }

  inMemoryStore.set(key, bucket);

  const remaining = Math.max(0, Math.floor(bucket.tokens));
  const timeToFullSec = Math.max(0, (config.capacity - bucket.tokens) / config.refillRate);
  const reset = Math.ceil(nowSec + timeToFullSec);

  return {
    allowed,
    limit: config.capacity,
    remaining,
    reset,
    retryAfter: allowed ? 0 : retryAfter,
  };
}

/**
 * Checks and consumes tokens from a rate-limiting bucket.
 *
 * Implements a token-bucket algorithm with:
 * 1. Fast Redis atomic Lua evaluation with short timeout.
 * 2. Automatic Fail-Open on Redis connection/command failures.
 * 3. In-memory fallback for local development and test environments.
 */
export async function checkRateLimit(
  identifier: string,
  tier: RateLimitTier | RateLimitTierConfig = "general",
  options: CheckRateLimitOptions = {}
): Promise<RateLimitResult> {
  const config: RateLimitTierConfig =
    typeof tier === "string" ? RATE_LIMIT_TIERS[tier] || RATE_LIMIT_TIERS.general : tier;

  const cost = options.cost ?? 1;
  const nowMs = options.now ?? Date.now();
  const nowSec = nowMs / 1000;
  const bucketKey = `ratelimit:${typeof tier === "string" ? tier : "custom"}:${identifier}`;

  const redis = getRedisClient();

  if (!redis) {
    return checkInMemory(bucketKey, config, cost, nowMs);
  }

  try {
    const ttlSeconds = Math.max(120, config.windowSeconds * 2);

    const redisPromise = async (): Promise<RateLimitResult> => {
      if (redis.status !== "ready" && redis.status !== "connecting" && redis.status !== "connect") {
        await redis.connect();
      }

      const rawResult = (await redis.eval(
        REDIS_TOKEN_BUCKET_LUA,
        1,
        bucketKey,
        config.capacity.toString(),
        config.refillRate.toString(),
        nowSec.toString(),
        cost.toString(),
        ttlSeconds.toString()
      )) as [number, number, number, number];

      const allowed = rawResult[0] === 1;
      const remaining = Number(rawResult[1]);
      const retryAfter = Number(rawResult[2]);
      const reset = Number(rawResult[3]);

      return {
        allowed,
        limit: config.capacity,
        remaining: Math.max(0, remaining),
        reset,
        retryAfter: allowed ? 0 : retryAfter,
      };
    };

    // Strict 100ms timeout race to prevent middleware latency spikes
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Redis rate-limit check timed out")), 100)
    );

    return await Promise.race([redisPromise(), timeoutPromise]);
  } catch (error) {
    // Fail-open contract: Never block legitimate users on telemetry/infrastructure failure
    console.warn(
      `[RateLimit] Redis fail-open triggered for identifier '${identifier}':`,
      error instanceof Error ? error.message : error
    );

    return {
      allowed: true,
      limit: config.capacity,
      remaining: config.capacity,
      reset: Math.ceil(nowSec + config.windowSeconds),
      retryAfter: 0,
      failedOpen: true,
    };
  }
}

/**
 * Checks whether an IP address belongs to standard private/internal/loopback ranges.
 */
export function isInternalIp(ip: string | null | undefined): boolean {
  if (!ip) return false;

  const cleanIp = ip.trim();

  // IPv4 Loopback & standard local
  if (
    cleanIp === "127.0.0.1" ||
    cleanIp === "::1" ||
    cleanIp === "localhost" ||
    cleanIp.startsWith("::ffff:127.0.0.1")
  ) {
    return true;
  }

  // IPv4 Private Subnets (RFC 1918)
  // 10.0.0.0/8
  if (cleanIp.startsWith("10.")) return true;
  // 192.168.0.0/16
  if (cleanIp.startsWith("192.168.")) return true;
  // 172.16.0.0/12 (172.16.x.x - 172.31.x.x)
  const match172 = /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(cleanIp);
  if (match172) return true;

  // Custom environment configured whitelist IPs
  const customWhitelist = process.env.RATE_LIMIT_WHITELIST_IPS;
  if (customWhitelist) {
    const allowedIps = customWhitelist.split(",").map((s) => s.trim());
    if (allowedIps.includes(cleanIp)) return true;
  }

  return false;
}

/**
 * Determines if a request is exempt from rate limiting (e.g. system webhooks, health probes).
 */
export function isRateLimitExempt(pathname: string, clientIp?: string | null): boolean {
  // Whitelist internal/private IPs
  if (clientIp && isInternalIp(clientIp)) {
    return true;
  }

  // Whitelist GitHub and Stripe webhook callbacks (automated events must never be rate-limited)
  if (
    pathname === "/api/github/webhooks" ||
    pathname === "/api/github/callback" ||
    pathname === "/api/stripe/webhook"
  ) {
    return true;
  }

  // Whitelist health probes, system status, and rate-limit landing UI itself
  if (
    pathname === "/api/health" ||
    pathname.startsWith("/api/health/") ||
    pathname === "/status" ||
    pathname.startsWith("/status/") ||
    pathname === "/too-many-requests" ||
    pathname.startsWith("/too-many-requests/")
  ) {
    return true;
  }

  // Next.js internal static assets & metadata
  if (
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico" ||
    pathname === "/sitemap.xml" ||
    pathname === "/robots.txt"
  ) {
    return true;
  }

  return false;
}

/**
 * Classifies a request path & method into a rate limiting tier.
 *
 * Sensitive/Expensive actions (5 req/min):
 * - POST /api/internal/github/pulls/review
 * - POST /api/internal/github/issues/triage
 * - POST /api/orgs/:orgId/billing/checkout
 * - Sensitive billing checkout / payment mutations
 *
 * General access (60 req/min):
 * - All other page views and API requests
 */
export function getRateLimitTier(pathname: string, method = "GET"): RateLimitTier {
  const normalizedMethod = method.toUpperCase();

  if (normalizedMethod === "POST") {
    if (
      pathname === "/api/internal/github/pulls/review" ||
      pathname === "/api/internal/github/issues/triage" ||
      /\/api\/orgs\/[^/]+\/billing\/checkout/.test(pathname) ||
      pathname === "/api/orgs/billing/checkout"
    ) {
      return "sensitive";
    }
  }

  return "general";
}

/**
 * Extracts client IP from standard proxy headers.
 */
export function extractClientIp(req: NextRequest | Headers | Record<string, string>): string {
  const getHeader = (name: string): string | null => {
    if (
      typeof req === "object" &&
      req !== null &&
      "headers" in req &&
      typeof (req as { headers?: { get?: (n: string) => string | null } }).headers?.get ===
        "function"
    ) {
      return (req as { headers: { get: (n: string) => string | null } }).headers.get(name);
    }
    if (
      typeof req === "object" &&
      req !== null &&
      "get" in req &&
      typeof (req as Headers).get === "function"
    ) {
      return (req as Headers).get(name);
    }
    const headersObj = req as Record<string, string>;
    return headersObj[name] || headersObj[name.toLowerCase()] || null;
  };

  const xForwardedFor = getHeader("x-forwarded-for");
  if (xForwardedFor) {
    const firstIp = xForwardedFor.split(",")[0]?.trim();
    if (firstIp) return firstIp;
  }

  const realIp =
    getHeader("x-real-ip") ||
    getHeader("cf-connecting-ip") ||
    getHeader("x-client-ip") ||
    getHeader("fastly-client-ip");

  if (realIp?.trim()) {
    return realIp.trim();
  }

  return "127.0.0.1";
}

/**
 * Extracts rate-limiting tracking identifier for a request.
 *
 * Bypass Prevention:
 * Priority: Authenticated User ID > Organization ID > Client IP
 * Prevents users behind shared NATs / VPNs from being blocked by bad actors.
 */
export function getRateLimitIdentifier(req: NextRequest): string {
  // 1. Explicit user ID header (if set by auth proxy / internal services)
  const headerUserId = req.headers.get("x-user-id");
  if (headerUserId?.trim()) {
    return `user:${headerUserId.trim()}`;
  }

  // 2. Better Auth session token cookie
  const sessionCookie =
    req.cookies.get("better-auth.session_token")?.value ||
    req.cookies.get("__Secure-better-auth.session_token")?.value;
  if (sessionCookie?.trim()) {
    return `session:${sessionCookie.trim()}`;
  }

  // 3. Organization context (from path or header)
  const headerOrgId = req.headers.get("x-org-id") || req.headers.get("x-organization-id");
  if (headerOrgId?.trim()) {
    return `org:${headerOrgId.trim()}`;
  }

  const orgPathMatch = req.nextUrl?.pathname?.match(/\/api\/orgs\/([^/]+)/);
  if (orgPathMatch && orgPathMatch[1]) {
    return `org:${orgPathMatch[1]}`;
  }

  // 4. Fallback to client IP address
  const clientIp = extractClientIp(req);
  return `ip:${clientIp}`;
}

/**
 * Top-level rate limit evaluator for Next.js middleware and API routes.
 */
export async function rateLimit(
  req: NextRequest,
  options: { tier?: RateLimitTier; cost?: number; now?: number; customIdentifier?: string } = {}
): Promise<RateLimitResult & { tier: RateLimitTier; identifier: string; exempt: boolean }> {
  const { pathname } = req.nextUrl;
  const clientIp = extractClientIp(req);

  const exempt = isRateLimitExempt(pathname, clientIp);
  const tier = options.tier ?? getRateLimitTier(pathname, req.method);
  const identifier = options.customIdentifier ?? getRateLimitIdentifier(req);

  if (exempt) {
    const config = RATE_LIMIT_TIERS[tier];
    return {
      allowed: true,
      limit: config.capacity,
      remaining: config.capacity,
      reset: Math.ceil((options.now ?? Date.now()) / 1000) + config.windowSeconds,
      retryAfter: 0,
      tier,
      identifier,
      exempt: true,
    };
  }

  const result = await checkRateLimit(identifier, tier, options);

  return {
    ...result,
    tier,
    identifier,
    exempt: false,
  };
}
