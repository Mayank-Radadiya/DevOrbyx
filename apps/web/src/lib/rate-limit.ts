import { Redis } from "ioredis";
import { NextResponse, type NextRequest } from "next/server";

export interface RateLimitTierConfig {
  capacity: number;
  refillRate: number; // tokens per second
  windowSeconds: number;
}

export const RATE_LIMIT_TIERS: Record<
  "general" | "auth" | "sensitive" | "webhook" | "plan_generation" | "run_creation" | "global",
  RateLimitTierConfig
> = {
  general: {
    capacity: 60,
    refillRate: 1, // 60 requests per 60s = 1 token/sec
    windowSeconds: 60,
  },
  auth: {
    capacity: 5,
    refillRate: 5 / 60, // 5 requests per 60s = 0.0833 tokens/sec (strict brute-force defense)
    windowSeconds: 60,
  },
  sensitive: {
    capacity: 5,
    refillRate: 5 / 60, // 5 requests per 60s = 0.0833 tokens/sec
    windowSeconds: 60,
  },
  webhook: {
    capacity: 100,
    refillRate: 100 / 60, // 100 requests per 60s = 1.667 tokens/sec (high tolerance)
    windowSeconds: 60,
  },
  plan_generation: {
    capacity: 10,
    refillRate: 10 / 60, // 10 requests per 60s = 0.166 tokens/sec (protects LLM egress)
    windowSeconds: 60,
  },
  run_creation: {
    capacity: 10,
    refillRate: 10 / 60, // 10 requests per 60s = 0.166 tokens/sec (restricts run dispatch)
    windowSeconds: 60,
  },
  global: {
    capacity: 300,
    refillRate: 5, // 300 requests per 60s = 5 tokens/sec
    windowSeconds: 60,
  },
};

export type RateLimitTier = keyof typeof RATE_LIMIT_TIERS;

export type RateLimitActorType =
  "user" | "org" | "global" | "ip" | "installation" | "custom" | "auth" | "webhook";

export const ACTOR_RATE_LIMITS: Record<
  "user" | "org" | "global",
  Partial<Record<RateLimitTier, RateLimitTierConfig>>
> = {
  user: {
    general: { capacity: 60, refillRate: 1, windowSeconds: 60 },
    auth: { capacity: 5, refillRate: 5 / 60, windowSeconds: 60 },
    sensitive: { capacity: 5, refillRate: 5 / 60, windowSeconds: 60 },
    plan_generation: { capacity: 10, refillRate: 10 / 60, windowSeconds: 60 },
    run_creation: { capacity: 10, refillRate: 10 / 60, windowSeconds: 60 },
    webhook: { capacity: 100, refillRate: 100 / 60, windowSeconds: 60 },
  },
  org: {
    general: { capacity: 200, refillRate: 200 / 60, windowSeconds: 60 },
    auth: { capacity: 5, refillRate: 5 / 60, windowSeconds: 60 },
    sensitive: { capacity: 5, refillRate: 5 / 60, windowSeconds: 60 },
    plan_generation: { capacity: 20, refillRate: 20 / 60, windowSeconds: 60 },
    run_creation: { capacity: 20, refillRate: 20 / 60, windowSeconds: 60 },
    webhook: { capacity: 120, refillRate: 2, windowSeconds: 60 },
  },
  global: {
    general: { capacity: 60, refillRate: 1, windowSeconds: 60 },
    auth: { capacity: 5, refillRate: 5 / 60, windowSeconds: 60 },
    sensitive: { capacity: 5, refillRate: 5 / 60, windowSeconds: 60 },
    webhook: { capacity: 100, refillRate: 100 / 60, windowSeconds: 60 },
    plan_generation: { capacity: 10, refillRate: 10 / 60, windowSeconds: 60 },
    run_creation: { capacity: 10, refillRate: 10 / 60, windowSeconds: 60 },
  },
};

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  reset: number; // Unix epoch seconds when bucket is refilled or next token is available
  retryAfter: number; // Seconds until next request is allowed (0 if allowed)
  failedOpen?: boolean;
  breachedKey?: string;
  breachedType?: string;
}

export interface MultiTierTarget {
  key: string;
  tier: RateLimitTier | RateLimitTierConfig;
  type?: RateLimitActorType;
}

export interface CheckRateLimitOptions {
  cost?: number;
  now?: number; // Epoch ms for deterministic testing
  requireRedis?: boolean; // Deny when the shared limiter is unavailable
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
 * Standard rate limiting response headers generator.
 */
export function createRateLimitHeaders(result: RateLimitResult): Headers {
  const retryAfter = Math.max(1, result.retryAfter || 1);
  return new Headers({
    "Retry-After": retryAfter.toString(),
    "X-RateLimit-Limit": result.limit.toString(),
    "X-RateLimit-Remaining": Math.max(0, result.remaining).toString(),
    "X-RateLimit-Reset": result.reset.toString(),
  });
}

/**
 * Standard 429 Too Many Requests response generator.
 */
export function createRateLimitResponse(
  result: RateLimitResult,
  message = "Too Many Requests. Please slow down and try again later."
): NextResponse {
  const headers = createRateLimitHeaders(result);
  const retryAfter = Math.max(1, result.retryAfter || 1);

  return NextResponse.json(
    {
      error: "Too Many Requests",
      message,
      retryAfter,
      limit: result.limit,
      remaining: Math.max(0, result.remaining),
      reset: result.reset,
    },
    {
      status: 429,
      headers,
    }
  );
}

/**
 * Redis Lua script to perform atomic token bucket evaluation across multiple keys simultaneously.
 * KEYS = [key_1, key_2, ... key_n]
 * ARGV = [now_sec, cost, capacity_1, refill_1, ttl_1, capacity_2, refill_2, ttl_2, ...]
 * Returns: { allowed (1 or 0), remaining_tokens, retry_after_sec, reset_epoch_sec, breached_key_idx (1-based, 0 if allowed) }
 */
const REDIS_MULTI_TOKEN_BUCKET_LUA = `
local n = #KEYS
local now = tonumber(ARGV[1])
local cost = tonumber(ARGV[2])

local can_allow = 1
local breached_index = 0
local remaining_tokens = {}
local retry_afters = {}
local resets = {}
local calculated_tokens = {}

for i = 1, n do
  local key = KEYS[i]
  local base_idx = 2 + (i - 1) * 3
  local capacity = tonumber(ARGV[base_idx + 1])
  local refill_rate = tonumber(ARGV[base_idx + 2])
  local ttl = tonumber(ARGV[base_idx + 3])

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

  if tokens < cost then
    can_allow = 0
    if breached_index == 0 then
      breached_index = i
    end
    local needed = cost - tokens
    local retry = math.ceil(needed / refill_rate)
    if retry < 1 then retry = 1 end
    retry_afters[i] = retry
  else
    retry_afters[i] = 0
  end

  calculated_tokens[i] = tokens
  remaining_tokens[i] = math.max(0, math.floor(tokens))
  resets[i] = math.ceil(now + math.max(0, (capacity - tokens) / refill_rate))
end

if can_allow == 1 then
  local min_remaining = 999999999
  local max_reset = 0
  for i = 1, n do
    local key = KEYS[i]
    local base_idx = 2 + (i - 1) * 3
    local capacity = tonumber(ARGV[base_idx + 1])
    local refill_rate = tonumber(ARGV[base_idx + 2])
    local ttl = tonumber(ARGV[base_idx + 3])

    local updated = calculated_tokens[i] - cost
    redis.call('HMSET', key, 'tokens', tostring(updated), 'last_refill', tostring(now))
    redis.call('EXPIRE', key, ttl)

    local rem = math.max(0, math.floor(updated))
    if rem < min_remaining then min_remaining = rem end
    local rst = math.ceil(now + math.max(0, (capacity - updated) / refill_rate))
    if rst > max_reset then max_reset = rst end
  end
  return { 1, min_remaining, 0, max_reset, 0 }
else
  local idx = breached_index
  return { 0, remaining_tokens[idx], retry_afters[idx], resets[idx], idx }
end
`;

/**
 * Executes multi-tier token bucket algorithm using in-memory store.
 */
function checkInMemoryMulti(
  targets: Array<{ key: string; config: RateLimitTierConfig; type?: string }>,
  cost: number,
  nowMs: number
): RateLimitResult & { breachedKey?: string; breachedType?: string } {
  const nowSec = nowMs / 1000;
  let canAllow = true;
  let breachedIdx = -1;

  type EvaluatedItem = {
    key: string;
    config: RateLimitTierConfig;
    type?: string;
    tokens: number;
    remaining: number;
    retryAfter: number;
    reset: number;
  };

  const evaluated: EvaluatedItem[] = [];

  for (let i = 0; i < targets.length; i++) {
    const { key, config, type } = targets[i];
    const bucket = inMemoryStore.get(key);
    let tokens: number;

    if (!bucket) {
      tokens = config.capacity;
    } else {
      const deltaSec = Math.max(0, (nowMs - bucket.lastRefill) / 1000);
      tokens = Math.min(config.capacity, bucket.tokens + deltaSec * config.refillRate);
    }

    let retryAfter = 0;
    if (tokens < cost) {
      canAllow = false;
      if (breachedIdx === -1) breachedIdx = i;
      const needed = cost - tokens;
      retryAfter = Math.max(1, Math.ceil(needed / config.refillRate));
    }

    const remaining = Math.max(0, Math.floor(tokens));
    const timeToFullSec = Math.max(0, (config.capacity - tokens) / config.refillRate);
    const reset = Math.ceil(nowSec + timeToFullSec);

    evaluated.push({
      key,
      config,
      type,
      tokens,
      remaining,
      retryAfter,
      reset,
    });
  }

  if (canAllow) {
    let minRemaining = Infinity;
    let maxReset = 0;
    let minCapacity = Infinity;

    for (const item of evaluated) {
      const updatedTokens = item.tokens - cost;
      inMemoryStore.set(item.key, {
        tokens: updatedTokens,
        lastRefill: nowMs,
      });

      const rem = Math.max(0, Math.floor(updatedTokens));
      if (rem < minRemaining) minRemaining = rem;
      if (item.config.capacity < minCapacity) minCapacity = item.config.capacity;
      const rst = Math.ceil(
        nowSec + Math.max(0, (item.config.capacity - updatedTokens) / item.config.refillRate)
      );
      if (rst > maxReset) maxReset = rst;
    }

    return {
      allowed: true,
      limit: minCapacity,
      remaining: minRemaining,
      reset: maxReset,
      retryAfter: 0,
    };
  } else {
    const breached = evaluated[breachedIdx];
    return {
      allowed: false,
      limit: breached.config.capacity,
      remaining: breached.remaining,
      reset: breached.reset,
      retryAfter: breached.retryAfter,
      breachedKey: breached.key,
      breachedType: breached.type,
    };
  }
}

/**
 * Checks and consumes tokens from multiple rate-limiting buckets simultaneously.
 *
 * Implements atomic multi-tier token bucket evaluation:
 * - Single atomic Redis Lua script evaluation for single-digit ms latency.
 * - Automatic fail-open on Redis errors.
 * - In-memory fallback for local environments and testing.
 */
export async function checkMultiRateLimit(
  targets: MultiTierTarget[],
  options: CheckRateLimitOptions = {}
): Promise<RateLimitResult> {
  if (targets.length === 0) {
    const nowSec = (options.now ?? Date.now()) / 1000;
    return {
      allowed: true,
      limit: 60,
      remaining: 60,
      reset: Math.ceil(nowSec + 60),
      retryAfter: 0,
    };
  }

  const cost = options.cost ?? 1;
  const nowMs = options.now ?? Date.now();
  const nowSec = nowMs / 1000;

  const resolvedTargets = targets.map((t) => {
    const config: RateLimitTierConfig =
      typeof t.tier === "string" ? RATE_LIMIT_TIERS[t.tier] || RATE_LIMIT_TIERS.general : t.tier;
    const prefix = t.type && !t.key.startsWith(`${t.type}:`) ? `${t.type}:` : "";
    const bucketKey = t.key.startsWith("ratelimit:") ? t.key : `ratelimit:${prefix}${t.key}`;
    return { key: bucketKey, config, type: t.type };
  });

  const redis = getRedisClient();

  if (!redis && !options.requireRedis) {
    return checkInMemoryMulti(resolvedTargets, cost, nowMs);
  }

  try {
    if (!redis) throw new Error("Redis rate limiting is disabled");
    const keys = resolvedTargets.map((t) => t.key);
    const args: string[] = [nowSec.toString(), cost.toString()];

    for (const t of resolvedTargets) {
      const ttl = Math.max(120, t.config.windowSeconds * 2);
      args.push(t.config.capacity.toString(), t.config.refillRate.toString(), ttl.toString());
    }

    const redisPromise = async (): Promise<RateLimitResult> => {
      if (redis.status !== "ready" && redis.status !== "connecting" && redis.status !== "connect") {
        await redis.connect();
      }

      const rawResult = (await redis.eval(
        REDIS_MULTI_TOKEN_BUCKET_LUA,
        keys.length,
        ...keys,
        ...args
      )) as [number, number, number, number, number];

      const allowed = rawResult[0] === 1;
      const remaining = Number(rawResult[1]);
      const retryAfter = Number(rawResult[2]);
      const reset = Number(rawResult[3]);
      const breachedIdx = Number(rawResult[4]);

      const breachedTarget = breachedIdx > 0 ? resolvedTargets[breachedIdx - 1] : undefined;
      const limit = breachedTarget
        ? breachedTarget.config.capacity
        : Math.min(...resolvedTargets.map((t) => t.config.capacity));

      return {
        allowed,
        limit,
        remaining: Math.max(0, remaining),
        reset,
        retryAfter: allowed ? 0 : retryAfter,
        breachedKey: breachedTarget?.key,
        breachedType: breachedTarget?.type,
      };
    };

    // Strict 100ms timeout race to prevent middleware latency spikes
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Redis rate-limit check timed out")), 100)
    );

    return await Promise.race([redisPromise(), timeoutPromise]);
  } catch (error) {
    console.warn(
      `[RateLimit] Redis failure for targets '${resolvedTargets.map((t) => t.key).join(", ")}':`,
      error instanceof Error ? error.message : error
    );

    const minCap = Math.min(...resolvedTargets.map((t) => t.config.capacity));
    return {
      allowed: !options.requireRedis,
      limit: minCap,
      remaining: options.requireRedis ? 0 : minCap,
      reset: Math.ceil(nowSec + 60),
      retryAfter: options.requireRedis ? 60 : 0,
      failedOpen: !options.requireRedis,
    };
  }
}

/**
 * Checks and consumes tokens from a rate-limiting bucket.
 * Delegates to checkMultiRateLimit for unified multi-tier enforcement.
 */
export async function checkRateLimit(
  identifier: string,
  tier: RateLimitTier | RateLimitTierConfig = "general",
  options: CheckRateLimitOptions = {}
): Promise<RateLimitResult> {
  const config: RateLimitTierConfig =
    typeof tier === "string" ? RATE_LIMIT_TIERS[tier] || RATE_LIMIT_TIERS.general : tier;
  const tierName = typeof tier === "string" ? tier : "custom";
  const bucketKey = `ratelimit:${tierName}:${identifier}`;

  return checkMultiRateLimit([{ key: bucketKey, tier: config, type: "custom" }], options);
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

  // GitHub checks installation or authenticated user quotas in the handlers.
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

function isAuthPath(pathname: string): boolean {
  return (
    pathname === "/api/auth" ||
    pathname.startsWith("/api/auth/") ||
    pathname === "/api/v1/auth/verify" ||
    pathname === "/sign-in" ||
    pathname.startsWith("/api/test-auth")
  );
}

/** Select the shared budget for a route and its aliases, leaving ordinary reads on general. */
export function getRateLimitTier(pathname: string, method = "GET"): RateLimitTier {
  const normalizedMethod = method.toUpperCase();

  // 1. Auth endpoints (Task 186): Extremely strict (5 req/min per IP) to prevent brute-force attacks
  if (isAuthPath(pathname)) {
    return "auth";
  }

  // 2. Webhook endpoints (Task 186): High tolerance (100 req/min)
  if (
    pathname.startsWith("/api/github/") ||
    pathname.startsWith("/api/slack/") ||
    pathname.startsWith("/api/stripe/")
  ) {
    return "webhook";
  }

  if (
    (normalizedMethod === "GET" || normalizedMethod === "HEAD") &&
    /^\/api\/orgs\/[^/]+\/(?:audit-export|audit-logs\/export)$/.test(pathname)
  ) {
    return "sensitive";
  }

  if (normalizedMethod === "POST") {
    // The plan budget protects both LLM calls and retrieval-augmented chat.
    if (
      (pathname.endsWith("/plan") &&
        (pathname.includes("/issues/") ||
          pathname.includes("/runs/") ||
          pathname.includes("/repos/"))) ||
      /^\/api\/orgs\/[^/]+\/repos\/[^/]+\/(?:chat|runs\/[^/]+\/plan\/(?:edit|regenerate))$/.test(
        pathname
      ) ||
      /^\/api\/repos\/[^/]+\/(?:ask|docs\/generate)$/.test(pathname) ||
      pathname === "/api/v1/scan/local"
    ) {
      return "plan_generation";
    }

    if (
      (pathname.endsWith("/runs") && pathname.includes("/repos/")) ||
      (pathname.includes("/runs/") && pathname.endsWith("/rerun")) ||
      /^\/api\/orgs\/[^/]+\/repos\/[^/]+\/(?:index|remediations(?:\/[^/]+\/retry)?)$/.test(
        pathname
      ) ||
      /^\/api\/repos\/[^/]+\/ingest$/.test(pathname) ||
      /^\/api\/v1\/orgs\/[^/]+\/repos\/[^/]+\/sync$/.test(pathname)
    ) {
      return "run_creation";
    }

    if (
      pathname === "/api/internal/github/pulls/review" ||
      pathname === "/api/internal/github/issues/triage" ||
      /\/api\/orgs\/[^/]+\/billing\/checkout/.test(pathname) ||
      pathname === "/api/orgs/billing/checkout" ||
      pathname === "/api/user/privacy/export" ||
      /^\/api\/invites\/[^/]+\/accept$/.test(pathname) ||
      /^\/api\/intake\/[^/]+\/(?:draft|confirm)$/.test(pathname)
    ) {
      return "sensitive";
    }
  }

  return "general";
}

/**
 * Extracts client IP from standard proxy headers.
 */
export function extractClientIp(
  req: NextRequest | Headers | Record<string, string>,
  fallback = "127.0.0.1"
): string {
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

  if (
    typeof req === "object" &&
    req !== null &&
    "ip" in req &&
    typeof (req as { ip?: unknown }).ip === "string"
  ) {
    const directIp = (req as { ip: string }).ip.trim();
    if (directIp) return directIp;
  }

  return fallback;
}

function getRateLimitOrg(req: NextRequest) {
  const header = req.headers.get("x-org-id") || req.headers.get("x-organization-id");
  return req.nextUrl.pathname.match(/^\/api\/(?:v1\/)?orgs\/([^/]+)/)?.[1] || header?.trim();
}

/**
 * Extracts rate-limiting tracking identifier for a request.
 *
 * Bypass Prevention:
 * Priority: Authenticated User ID > Organization ID > Client IP
 * Prevents users behind shared NATs / VPNs from being blocked by bad actors.
 */
export function getRateLimitIdentifier(req: NextRequest): string {
  const pathname = req.nextUrl?.pathname || "";

  // Auth endpoints (Task 186): Strictly IP-bound to prevent brute-force attacks
  if (isAuthPath(pathname)) {
    const clientIp = extractClientIp(req, "unknown");
    return `auth:ip:${clientIp}`;
  }

  // Webhook endpoints (Task 186): Mapped to source signature rather than IP when available
  if (
    pathname.startsWith("/api/github/") ||
    pathname.startsWith("/api/slack/") ||
    pathname.startsWith("/api/stripe/")
  ) {
    const signature =
      req.headers.get("x-hub-signature-256") ||
      req.headers.get("x-slack-signature") ||
      req.headers.get("stripe-signature") ||
      req.headers.get("x-hub-signature");
    if (signature?.trim()) {
      return `sig:${signature.trim()}`;
    }
  }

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

  const orgId = getRateLimitOrg(req);
  if (orgId) return `org:${orgId}`;

  // 4. Fallback to client IP address
  const clientIp = extractClientIp(req, "unknown");
  return `ip:${clientIp}`;
}

/**
 * Top-level rate limit evaluator for Next.js middleware and API routes.
 * Supports simultaneous multi-tier enforcement across user, organization, and IP/global.
 */
export async function rateLimit(
  req: NextRequest,
  options: {
    tier?: RateLimitTier;
    cost?: number;
    now?: number;
    customIdentifier?: string;
    targets?: MultiTierTarget[];
  } = {}
): Promise<
  RateLimitResult & {
    tier: RateLimitTier;
    identifier: string;
    exempt: boolean;
  }
> {
  const { pathname } = req.nextUrl;
  // An absent address is not evidence that this request came from loopback.
  const clientIp = extractClientIp(req, "unknown");

  const exempt = isRateLimitExempt(pathname, clientIp);
  const tier = options.tier ?? getRateLimitTier(pathname, req.method);
  const defaultIdentifier = options.customIdentifier ?? getRateLimitIdentifier(req);

  if (exempt) {
    const config = RATE_LIMIT_TIERS[tier];
    return {
      allowed: true,
      limit: config.capacity,
      remaining: config.capacity,
      reset: Math.ceil((options.now ?? Date.now()) / 1000) + config.windowSeconds,
      retryAfter: 0,
      tier,
      identifier: defaultIdentifier,
      exempt: true,
    };
  }

  // If explicit targets were supplied, evaluate them directly
  if (options.targets && options.targets.length > 0) {
    const multiResult = await checkMultiRateLimit(options.targets, options);
    return {
      ...multiResult,
      tier,
      identifier: options.targets[0].key,
      exempt: false,
    };
  }

  // If custom identifier was supplied, evaluate single bucket
  if (options.customIdentifier) {
    const singleResult = await checkRateLimit(options.customIdentifier, tier, options);
    return {
      ...singleResult,
      tier,
      identifier: options.customIdentifier,
      exempt: false,
    };
  }

  // 1. Auth tier (Task 186): Strictly 5 req/min per IP to prevent brute-force attacks
  if (tier === "auth") {
    const authTarget: MultiTierTarget = {
      key: `auth:ip:${clientIp}`,
      tier: RATE_LIMIT_TIERS.auth,
      type: "auth",
    };
    const result = await checkMultiRateLimit([authTarget], options);
    return {
      ...result,
      tier,
      identifier: `auth:ip:${clientIp}`,
      exempt: false,
    };
  }

  // 2. Webhook tier (Task 186): High tolerance (100 req/min), mapped to source signature rather than IP when available
  if (tier === "webhook") {
    const signature =
      req.headers.get("x-hub-signature-256") ||
      req.headers.get("x-slack-signature") ||
      req.headers.get("stripe-signature") ||
      req.headers.get("x-hub-signature");
    const webhookKey = signature?.trim() ? `sig:${signature.trim()}` : `ip:${clientIp}`;
    const webhookTarget: MultiTierTarget = {
      key: `webhook:${webhookKey}`,
      tier: RATE_LIMIT_TIERS.webhook,
      type: "webhook",
    };
    // A delivery signature changes with the payload. Keep the replay cap and bound the source too.
    const webhookTargets = [webhookTarget];
    if (signature?.trim()) {
      webhookTargets.push({ ...webhookTarget, key: `webhook:ip:${clientIp}` });
    }
    const result = await checkMultiRateLimit(webhookTargets, options);
    return {
      ...result,
      tier,
      identifier: `webhook:${webhookKey}`,
      exempt: false,
    };
  }

  // Build simultaneous multi-tier targets for API and application traffic
  const targets: MultiTierTarget[] = [];

  // A single bucket cannot safely alternate refill rates. Charge the general budget
  // alongside the stricter budget so ordinary reads cannot refill a costly action.
  function addActor(type: keyof typeof ACTOR_RATE_LIMITS, key: string) {
    const limits = ACTOR_RATE_LIMITS[type];
    targets.push({ type, key, tier: limits.general ?? "general" });
    if (tier !== "general") {
      // Plans and runs have always shared a dispatch budget.
      const budget = tier === "plan_generation" ? "run_creation" : tier;
      targets.push({ type, key: `${budget}:${key}`, tier: limits[tier] ?? tier });
    }
  }

  const headerUserId = req.headers.get("x-user-id")?.trim();
  const sessionToken =
    req.cookies.get("better-auth.session_token")?.value ||
    req.cookies.get("__Secure-better-auth.session_token")?.value;

  if (headerUserId) addActor("user", `user:${headerUserId}`);
  else if (sessionToken?.trim()) addActor("user", `session:${sessionToken.trim()}`);

  const orgId = getRateLimitOrg(req);
  if (orgId) addActor("org", `org:${orgId}`);

  if (!headerUserId && !sessionToken?.trim()) {
    addActor("global", `ip:${clientIp}`);
  } else {
    // Authenticated: Apply high global IP capacity to avoid NAT/VPN collisions
    targets.push({
      key: `ip:${clientIp}`,
      tier: RATE_LIMIT_TIERS.global,
      type: "ip",
    });
  }

  const result = await checkMultiRateLimit(targets, options);

  return {
    ...result,
    tier,
    identifier: defaultIdentifier,
    exempt: false,
  };
}
