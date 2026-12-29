import { SignJWT, jwtVerify } from "jose";
import { isValidUuid } from "../rbac";

const STATE_TTL_SECONDS = 600; // 10-minute expiration per Task 164

function stateSecret(): Uint8Array {
  const secret = process.env.SLACK_STATE_SECRET?.trim() || process.env.ENCRYPTION_KEY?.trim();
  if (!secret) throw new Error("Slack OAuth state signing is not configured");
  return new TextEncoder().encode(secret);
}

export interface SlackStateClaims {
  orgId: string;
  userId: string;
  nonce: string;
}

/**
 * Signs an HMAC (HS256 JWT) OAuth state token binding org_id + user + nonce.
 * CSRF defense: callback must verify this before any Slack API or DB call.
 */
export async function signSlackState(claims: Omit<SlackStateClaims, "nonce">): Promise<string> {
  const nonce = globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return new SignJWT({ orgId: claims.orgId, userId: claims.userId, nonce })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${STATE_TTL_SECONDS}s`)
    .sign(stateSecret());
}

/** Verifies signature + expiry + claim shape. Returns null on any failure (fail closed). */
export async function verifySlackState(state: string): Promise<SlackStateClaims | null> {
  if (!state) return null;
  try {
    const { payload } = await jwtVerify(state, stateSecret());
    const { orgId, userId, nonce } = payload as Record<string, unknown>;
    if (typeof orgId !== "string" || typeof userId !== "string" || typeof nonce !== "string") {
      return null;
    }
    if (!isValidUuid(orgId) || !isValidUuid(userId) || nonce.length === 0) {
      return null;
    }
    return { orgId, userId, nonce };
  } catch {
    return null;
  }
}
