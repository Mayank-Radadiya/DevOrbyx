import crypto from "crypto";
import { and, desc, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, orgApiKeys, type OrgApiKey, type OrgApiKeyScope } from "@/db";

export const ORG_API_KEY_PREFIX = "do_org_";

export { ORG_API_KEY_SCOPES } from "@/db";
export type { OrgApiKeyScope };

/**
 * Computes a SHA-256 hash of a raw Organization API Key string.
 * The plaintext key is never stored — only this irreversible hash.
 */
export function hashApiKey(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/**
 * Generates a cryptographically secure raw Organization API Key.
 * Format: `do_org_` + 64 hex characters (32 bytes entropy).
 * The unique prefix enables GitHub Secret Scanning identification.
 */
export function generateOrgApiKey(): { key: string; keyHash: string; prefix: string } {
  const key = `${ORG_API_KEY_PREFIX}${crypto.randomBytes(32).toString("hex")}`;
  return {
    key,
    keyHash: hashApiKey(key),
    // Store a short prefix for UI display and secret-scanning identification
    prefix: key.slice(0, 16),
  };
}

export interface CreateOrgApiKeyOptions {
  orgId: string;
  name: string;
  scopes: OrgApiKeyScope[];
  createdBy?: string | null;
  expiresInDays?: number | null;
}

export interface CreatedOrgApiKeyResult {
  id: string;
  name: string;
  key: string;
  prefix: string;
  scopes: OrgApiKeyScope[];
  expiresAt: Date | null;
  createdAt: Date;
}

/**
 * Creates and stores a new Organization API Key.
 * The raw key is returned ONCE to the caller and NEVER stored in the database.
 */
export async function createOrgApiKey({
  orgId,
  name,
  scopes,
  createdBy,
  expiresInDays,
}: CreateOrgApiKeyOptions): Promise<CreatedOrgApiKeyResult> {
  const { key, keyHash, prefix } = generateOrgApiKey();

  let expiresAt: Date | null = null;
  if (expiresInDays && expiresInDays > 0) {
    expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);
  }

  const [inserted] = await db
    .insert(orgApiKeys)
    .values({
      orgId,
      name,
      keyHash,
      prefix,
      scopes,
      createdBy: createdBy ?? null,
      expiresAt,
    })
    .returning();

  return {
    id: inserted.id,
    name: inserted.name,
    key,
    prefix: inserted.prefix,
    scopes: inserted.scopes,
    expiresAt: inserted.expiresAt,
    createdAt: inserted.createdAt,
  };
}

export interface VerifiedOrgApiKeyResult {
  orgId: string;
  key: OrgApiKey;
}

/**
 * Verifies a raw Organization API Key against the database.
 *
 * Security checks (in order):
 * 1. Format check — instantly reject tokens without the `do_org_` prefix
 *    BEFORE hashing or querying, saving DB round-trips during brute-force attacks.
 * 2. Hashes token and queries by key_hash (SHA-256, indexed unique).
 * 3. Constant-time comparison (timingSafeEqual) against the stored hash.
 * 4. Rejects expired keys (expires_at > now or null).
 * 5. Enforces the required scope, if provided.
 * 6. Asynchronously updates `last_used_at` (non-blocking).
 *
 * Returns the tenant context (org_id) the key acts on behalf of, or null.
 */
export async function verifyOrgApiKey(
  rawToken: string,
  requiredScope?: OrgApiKeyScope
): Promise<VerifiedOrgApiKeyResult | null> {
  try {
    // Fast-fail on format mismatch before any crypto or DB work
    if (!rawToken || typeof rawToken !== "string" || !rawToken.startsWith(ORG_API_KEY_PREFIX)) {
      return null;
    }

    const hashedKey = hashApiKey(rawToken);

    const [keyRecord] = await db
      .select()
      .from(orgApiKeys)
      .where(eq(orgApiKeys.keyHash, hashedKey))
      .limit(1);

    if (!keyRecord) {
      return null;
    }

    // Constant-time timingSafeEqual comparison to protect against timing attacks
    const storedHashBuf = Buffer.from(keyRecord.keyHash, "utf-8");
    const computedHashBuf = Buffer.from(hashedKey, "utf-8");

    if (
      storedHashBuf.length !== computedHashBuf.length ||
      !crypto.timingSafeEqual(storedHashBuf, computedHashBuf)
    ) {
      return null;
    }

    // Check expiration
    if (keyRecord.expiresAt && new Date(keyRecord.expiresAt).getTime() < Date.now()) {
      return null;
    }

    // Enforce scope
    if (requiredScope && !(keyRecord.scopes ?? []).includes(requiredScope)) {
      return null;
    }

    // Update last_used_at asynchronously (fail-open/non-blocking)
    db.update(orgApiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(orgApiKeys.id, keyRecord.id))
      .catch(() => {
        // Suppress background update errors
      });

    return {
      orgId: keyRecord.orgId,
      key: keyRecord,
    };
  } catch {
    // Fail closed on any DB or runtime error
    return null;
  }
}

function extractBearerToken(request: NextRequest): string | null {
  const authHeader = request.headers.get("authorization");
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

/**
 * Lists all Organization API Keys for a given org.
 * Returns metadata and safe prefix, never the raw key or key hash.
 */
export async function listOrgApiKeys(orgId: string) {
  return await db
    .select({
      id: orgApiKeys.id,
      name: orgApiKeys.name,
      prefix: orgApiKeys.prefix,
      scopes: orgApiKeys.scopes,
      expiresAt: orgApiKeys.expiresAt,
      lastUsedAt: orgApiKeys.lastUsedAt,
      createdAt: orgApiKeys.createdAt,
    })
    .from(orgApiKeys)
    .where(eq(orgApiKeys.orgId, orgId))
    .orderBy(desc(orgApiKeys.createdAt));
}

/**
 * Revokes (deletes) an Organization API Key by ID for a given org.
 * Enforces tenant isolation.
 */
export async function revokeOrgApiKey(orgId: string, keyId: string): Promise<boolean> {
  const deleted = await db
    .delete(orgApiKeys)
    .where(and(eq(orgApiKeys.id, keyId), eq(orgApiKeys.orgId, orgId)))
    .returning({ id: orgApiKeys.id });

  return deleted.length > 0;
}

type ApiKeyRouteContext = {
  orgId: string;
  apiKey: OrgApiKey;
  params?: Record<string, string | string[] | undefined>;
};

type ApiKeyProtectedHandler = (
  req: NextRequest,
  ctx: ApiKeyRouteContext
) => Promise<Response> | Response;

async function resolveParams(
  routeProps?: unknown
): Promise<Record<string, string | string[] | undefined> | undefined> {
  if (!routeProps || typeof routeProps !== "object") return undefined;
  const params = (routeProps as { params?: unknown }).params;
  if (!params) return undefined;
  return (await Promise.resolve(params)) as Record<string, string | string[] | undefined>;
}

/**
 * Wraps a Public REST API (/api/v1) route handler with Organization API Key authentication.
 * Unlike withRole (session-based), this is exclusively machine-to-machine:
 * - 401 Unauthorized for missing/invalid/expired keys.
 * - 403 Forbidden when the key is valid but lacks the required scope.
 * - 404 Not Found when the URL orgId doesn't match the key's tenant (no leak).
 */
export function withApiKey(requiredScope?: OrgApiKeyScope, handler?: ApiKeyProtectedHandler) {
  return async (req: NextRequest, routeProps?: unknown): Promise<Response> => {
    const token = extractBearerToken(req);
    if (!token) {
      return NextResponse.json({ error: "Missing API key" }, { status: 401 });
    }

    // Fast format check before any DB work (brute-force protection)
    if (!token.startsWith(ORG_API_KEY_PREFIX)) {
      return NextResponse.json({ error: "Invalid API key" }, { status: 401 });
    }

    const verified = await verifyOrgApiKey(token);
    if (!verified) {
      return NextResponse.json({ error: "Invalid API key" }, { status: 401 });
    }

    if (requiredScope && !(verified.key.scopes ?? []).includes(requiredScope)) {
      return NextResponse.json(
        { error: `Insufficient scope. Required: ${requiredScope}` },
        { status: 403 }
      );
    }

    // Tenant isolation: URL orgId must match the key's org
    const params = await resolveParams(routeProps);
    const urlOrgId = params?.orgId;
    if (typeof urlOrgId === "string" && urlOrgId && urlOrgId !== verified.orgId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return handler!(req, {
      orgId: verified.orgId,
      apiKey: verified.key,
      params,
    });
  };
}
