import crypto from "crypto";
import { and, desc, eq } from "drizzle-orm";
import { db, personalAccessTokens, users, type PersonalAccessToken, type User } from "@/db";

export const PAT_PREFIX = "do_pat_";

/**
 * Computes a SHA-256 hash of a raw Personal Access Token string.
 * SHA-256 provides instant, non-blocking verification for high-entropy tokens.
 */
export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/**
 * Generates a cryptographically secure raw Personal Access Token.
 * Format: `do_pat_` + 64 hex characters (32 bytes entropy).
 */
export function generateRawToken(): string {
  const entropy = crypto.randomBytes(32).toString("hex");
  return `${PAT_PREFIX}${entropy}`;
}

export interface CreatePatOptions {
  userId: string;
  name: string;
  expiresInDays?: number | null;
}

export interface CreatedPatResult {
  id: string;
  name: string;
  token: string;
  prefix: string;
  expiresAt: Date | null;
  createdAt: Date;
}

/**
 * Creates and stores a new Personal Access Token in the database.
 * The raw token is returned once and NEVER stored in the database.
 */
export async function createPersonalAccessToken({
  userId,
  name,
  expiresInDays,
}: CreatePatOptions): Promise<CreatedPatResult> {
  const rawToken = generateRawToken();
  const tokenHash = hashToken(rawToken);

  // Store a prefix for UI display (first 16 chars: "do_pat_xxxxxxxx")
  const prefix = rawToken.slice(0, 16);

  let expiresAt: Date | null = null;
  if (expiresInDays && expiresInDays > 0) {
    expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);
  }

  const [inserted] = await db
    .insert(personalAccessTokens)
    .values({
      userId,
      name,
      tokenHash,
      prefix,
      expiresAt,
    })
    .returning();

  return {
    id: inserted.id,
    name: inserted.name,
    token: rawToken,
    prefix: inserted.prefix || prefix,
    expiresAt: inserted.expiresAt,
    createdAt: inserted.createdAt,
  };
}

export interface VerifiedPatResult {
  user: User;
  token: PersonalAccessToken;
}

/**
 * Verifies a raw Personal Access Token against the database.
 *
 * Security checks:
 * 1. Checks format (must begin with `do_pat_`).
 * 2. Hashes token and queries by token_hash.
 * 3. Uses constant-time string comparison (timingSafeEqual) against in-memory hash.
 * 4. Verifies the token is not expired (expires_at > now or null).
 * 5. Asynchronously updates `last_used_at` timestamp.
 * 6. Returns the associated user record.
 */
export async function verifyPersonalAccessToken(
  rawToken: string
): Promise<VerifiedPatResult | null> {
  try {
    if (!rawToken || typeof rawToken !== "string" || !rawToken.startsWith(PAT_PREFIX)) {
      return null;
    }

    const hashedToken = hashToken(rawToken);

    // Query PAT record
    const [tokenRecord] = await db
      .select()
      .from(personalAccessTokens)
      .where(eq(personalAccessTokens.tokenHash, hashedToken))
      .limit(1);

    if (!tokenRecord) {
      return null;
    }

    // Constant-time timingSafeEqual comparison to protect against timing attacks
    const tokenHashBuf = Buffer.from(tokenRecord.tokenHash, "utf-8");
    const computedHashBuf = Buffer.from(hashedToken, "utf-8");

    if (
      tokenHashBuf.length !== computedHashBuf.length ||
      !crypto.timingSafeEqual(tokenHashBuf, computedHashBuf)
    ) {
      return null;
    }

    // Check expiration
    if (tokenRecord.expiresAt && new Date(tokenRecord.expiresAt).getTime() < Date.now()) {
      return null;
    }

    // Update last_used_at asynchronously (fail-open/non-blocking)
    db.update(personalAccessTokens)
      .set({ lastUsedAt: new Date() })
      .where(eq(personalAccessTokens.id, tokenRecord.id))
      .catch(() => {
        // Suppress background update errors
      });

    // Query associated user
    const [userRecord] = await db
      .select()
      .from(users)
      .where(eq(users.id, tokenRecord.userId))
      .limit(1);

    if (!userRecord || userRecord.deletedAt) {
      return null;
    }

    return {
      user: userRecord,
      token: tokenRecord,
    };
  } catch {
    // Fail closed on any DB or runtime error
    return null;
  }
}

/**
 * Lists all Personal Access Tokens for a given user.
 * Returns metadata and prefix, never the raw token or token_hash.
 */
export async function listPersonalAccessTokens(userId: string) {
  return await db
    .select({
      id: personalAccessTokens.id,
      name: personalAccessTokens.name,
      prefix: personalAccessTokens.prefix,
      expiresAt: personalAccessTokens.expiresAt,
      lastUsedAt: personalAccessTokens.lastUsedAt,
      createdAt: personalAccessTokens.createdAt,
    })
    .from(personalAccessTokens)
    .where(eq(personalAccessTokens.userId, userId))
    .orderBy(desc(personalAccessTokens.createdAt));
}

/**
 * Revokes a Personal Access Token by ID for the authenticated user.
 * Enforces user/tenant isolation.
 */
export async function revokePersonalAccessToken(userId: string, tokenId: string): Promise<boolean> {
  const deleted = await db
    .delete(personalAccessTokens)
    .where(and(eq(personalAccessTokens.id, tokenId), eq(personalAccessTokens.userId, userId)))
    .returning({ id: personalAccessTokens.id });

  return deleted.length > 0;
}
