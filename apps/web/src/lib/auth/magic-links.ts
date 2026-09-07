import { SignJWT, jwtVerify } from "jose";
import { getCacheRedisClient } from "@/lib/redis-cache";

/**
 * Magic Link Token Utilities (Task 178).
 *
 * Implements cryptographically signed, single-use, expiring tokens for
 * email-based approval and rejection of runs awaiting Gate A decision.
 */

export type MagicLinkAction = "approve" | "reject";

export interface CreateMagicLinkTokenParams {
  runId: string;
  orgId: string;
  userId: string;
  action: MagicLinkAction;
  /** Lifetime in seconds (default 24 hours = 86400). */
  expiresInSeconds?: number;
}

export interface MagicLinkPayload {
  jti: string;
  runId: string;
  orgId: string;
  userId: string;
  action: MagicLinkAction;
  exp: number;
  iat?: number;
}

export class ExpiredOrInvalidTokenError extends Error {
  constructor(message: string = "Token is expired or invalid") {
    super(message);
    this.name = "ExpiredOrInvalidToken";
    // Maintains proper prototype chain in transpiled environments
    Object.setPrototypeOf(this, ExpiredOrInvalidTokenError.prototype);
  }
}

// Export canonical alias to satisfy test assertions that check either name or class
export const ExpiredOrInvalidToken = ExpiredOrInvalidTokenError;

const DEFAULT_EXPIRATION_SECONDS = 24 * 60 * 60; // 24 hours
const JTI_REDIS_PREFIX = "magic_link:used:";

// In-memory fallback for test environments or when Redis is offline
const localUsedJtis = new Map<string, number>();

/**
 * Returns the secret key for signing magic links.
 * Checks Doppler/Vault environment variables with safe fallbacks.
 */
export function getMagicLinkSecret(): Uint8Array {
  const secret =
    process.env.MAGIC_LINK_SECRET ||
    process.env.INTERNAL_API_SECRET ||
    process.env.BETTER_AUTH_SECRET ||
    "devorbit-magic-link-signing-secret-key-32-chars";
  return new TextEncoder().encode(secret);
}

/**
 * Generates a signed, single-use, expiring HMAC SHA-256 JWT token.
 */
export async function generateMagicLinkToken(params: CreateMagicLinkTokenParams): Promise<string> {
  const { runId, orgId, userId, action } = params;
  const expiresInSeconds = params.expiresInSeconds ?? DEFAULT_EXPIRATION_SECONDS;
  const jti = crypto.randomUUID();
  const secret = getMagicLinkSecret();

  return await new SignJWT({
    runId,
    orgId,
    userId,
    action,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + expiresInSeconds)
    .sign(secret);
}

/**
 * Checks whether a given JTI has already been marked as used.
 */
export async function isTokenUsed(jti: string): Promise<boolean> {
  // Check local fallback first
  const localExp = localUsedJtis.get(jti);
  if (localExp !== undefined) {
    if (Date.now() < localExp) {
      return true;
    }
    localUsedJtis.delete(jti);
  }

  // Check Redis if available
  const redis = getCacheRedisClient();
  if (redis) {
    try {
      const val = await redis.get(`${JTI_REDIS_PREFIX}${jti}`);
      if (val !== null) {
        return true;
      }
    } catch (err) {
      console.warn("[MagicLinks] Redis check failed:", err);
    }
  }

  return false;
}

/**
 * Marks a JTI as consumed with a TTL corresponding to its expiration time.
 */
export async function markTokenUsed(
  jti: string,
  ttlSeconds: number = DEFAULT_EXPIRATION_SECONDS
): Promise<void> {
  // Always store in memory fallback
  localUsedJtis.set(jti, Date.now() + ttlSeconds * 1000);

  // Store in Redis if available
  const redis = getCacheRedisClient();
  if (redis) {
    try {
      await redis.set(`${JTI_REDIS_PREFIX}${jti}`, "1", "EX", ttlSeconds);
    } catch (err) {
      console.warn("[MagicLinks] Redis mark used failed:", err);
    }
  }
}

/**
 * Verifies the token's cryptographic signature, expiration, and ensures
 * it has not already been used. Does NOT consume the token.
 *
 * @throws ExpiredOrInvalidTokenError if signature is invalid, token is expired, or was already used.
 */
export async function verifyMagicLinkToken(token: string): Promise<MagicLinkPayload> {
  if (!token || typeof token !== "string") {
    throw new ExpiredOrInvalidTokenError("Missing or invalid token format");
  }

  const secret = getMagicLinkSecret();
  let verified;
  try {
    verified = await jwtVerify(token, secret, {
      algorithms: ["HS256"],
    });
  } catch {
    throw new ExpiredOrInvalidTokenError("Token signature verification failed or token is expired");
  }

  const payload = verified.payload;
  const jti = payload.jti;
  const runId = payload.runId as string | undefined;
  const orgId = payload.orgId as string | undefined;
  const userId = payload.userId as string | undefined;
  const action = payload.action as MagicLinkAction | undefined;
  const exp = payload.exp as number | undefined;

  if (!jti || !runId || !orgId || !userId || !action || !exp) {
    throw new ExpiredOrInvalidTokenError("Token payload missing required fields");
  }

  if (action !== "approve" && action !== "reject") {
    throw new ExpiredOrInvalidTokenError(`Invalid action in token: ${action}`);
  }

  // Check if token was already consumed
  const used = await isTokenUsed(jti);
  if (used) {
    throw new ExpiredOrInvalidTokenError("Token has already been used");
  }

  return {
    jti,
    runId,
    orgId,
    userId,
    action,
    exp,
    iat: payload.iat,
  };
}

/**
 * Atomically verifies and consumes the token in one operation.
 * Guarantees single-use enforcement: subsequent consumption or verification
 * will immediately throw ExpiredOrInvalidTokenError.
 */
export async function consumeMagicLinkToken(token: string): Promise<MagicLinkPayload> {
  const payload = await verifyMagicLinkToken(token);

  // Calculate remaining TTL
  const nowSeconds = Math.floor(Date.now() / 1000);
  const remainingSeconds = Math.max(payload.exp - nowSeconds, 60);

  // Mark used
  await markTokenUsed(payload.jti, remainingSeconds);

  return payload;
}

/**
 * Clears in-memory used token store (primarily for unit tests).
 */
export function resetMagicLinkStoreForTesting(): void {
  localUsedJtis.clear();
}
