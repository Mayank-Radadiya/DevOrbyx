import { SignJWT, jwtVerify } from "jose";
import { canPerformAction, getUserOrgRole, isValidUuid } from "@/lib/rbac";
import { ensureCacheRedisConnected, getCacheRedisClient } from "@/lib/redis-cache";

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

// Local development and tests can use a process-local replay store.
const localUsedJtis = new Map<string, number>();

/** Returns the configured signing key for email decision links. */
export function getMagicLinkSecret(): Uint8Array {
  const secret =
    process.env.MAGIC_LINK_SECRET?.trim() ||
    process.env.INTERNAL_API_SECRET?.trim() ||
    process.env.BETTER_AUTH_SECRET?.trim();
  if (!secret) {
    throw new Error("Magic link signing secret is not configured");
  }
  return new TextEncoder().encode(secret);
}

function replayStore() {
  const redis = getCacheRedisClient();
  if (!redis && process.env.NODE_ENV === "production") {
    throw new Error("Magic link replay store is unavailable");
  }
  return redis;
}

function isLocalTokenUsed(jti: string): boolean {
  const exp = localUsedJtis.get(jti);
  if (exp === undefined) return false;
  if (Date.now() < exp) return true;
  localUsedJtis.delete(jti);
  return false;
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
  const redis = replayStore();
  if (!redis) return isLocalTokenUsed(jti);
  await ensureCacheRedisConnected(redis);
  return (await redis.get(`${JTI_REDIS_PREFIX}${jti}`)) !== null;
}

/**
 * Claims a JTI once, with a TTL corresponding to its expiration time.
 */
export async function markTokenUsed(
  jti: string,
  ttlSeconds: number = DEFAULT_EXPIRATION_SECONDS
): Promise<void> {
  const redis = replayStore();
  if (redis) {
    await ensureCacheRedisConnected(redis);
    const result = await redis.set(`${JTI_REDIS_PREFIX}${jti}`, "1", "EX", ttlSeconds, "NX");
    if (result !== "OK") {
      throw new ExpiredOrInvalidTokenError("Token has already been used");
    }
    return;
  }

  if (isLocalTokenUsed(jti)) {
    throw new ExpiredOrInvalidTokenError("Token has already been used");
  }
  localUsedJtis.set(jti, Date.now() + ttlSeconds * 1000);
}

/**
 * Verifies the signature, expiry, current recipient role, and unused status without consuming the link.
 *
 * @throws ExpiredOrInvalidTokenError if signature is invalid, token is expired, or was already used.
 */
export async function verifyMagicLinkToken(token: string): Promise<MagicLinkPayload> {
  if (!token || typeof token !== "string") {
    throw new ExpiredOrInvalidTokenError("Missing or invalid token format");
  }

  let verified;
  try {
    verified = await jwtVerify(token, getMagicLinkSecret(), {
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

  if (
    !jti ||
    !isValidUuid(runId) ||
    !isValidUuid(orgId) ||
    !isValidUuid(userId) ||
    !action ||
    !exp
  ) {
    throw new ExpiredOrInvalidTokenError("Token payload missing required fields");
  }

  if (action !== "approve" && action !== "reject") {
    throw new ExpiredOrInvalidTokenError(`Invalid action in token: ${action}`);
  }

  const role = await getUserOrgRole(userId, orgId);
  if (!role || !canPerformAction(role, "approve")) {
    throw new ExpiredOrInvalidTokenError();
  }

  let used: boolean;
  try {
    used = await isTokenUsed(jti);
  } catch (error) {
    console.error("[MagicLinks] Replay store lookup failed:", error);
    throw new ExpiredOrInvalidTokenError("Unable to validate this link");
  }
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
