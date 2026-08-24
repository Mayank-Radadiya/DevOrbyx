import crypto from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { and, eq, isNull, desc } from "drizzle-orm";
import { db, orgs, scimTokens, type Org, type User } from "@/db";

export const SCIM_TOKEN_PREFIX = "do_scim_";
export const SCIM_USER_SCHEMA = "urn:ietf:params:scim:schemas:core:2.0:User";
export const SCIM_LIST_RESPONSE_SCHEMA = "urn:ietf:params:scim:api:messages:2.0:ListResponse";
export const SCIM_ERROR_SCHEMA = "urn:ietf:params:scim:api:messages:2.0:Error";
export const SCIM_PATCH_OP_SCHEMA = "urn:ietf:params:scim:api:messages:2.0:PatchOp";
export const SCIM_CONTENT_TYPE = "application/scim+json; charset=utf-8";

/**
 * Computes a SHA-256 hash of a raw SCIM Bearer Token string.
 */
export function hashScimToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/**
 * Generates a cryptographically secure raw SCIM Token.
 * Format: `do_scim_` + 64 hex characters (32 bytes entropy).
 */
export function generateRawScimToken(): string {
  const entropy = crypto.randomBytes(32).toString("hex");
  return `${SCIM_TOKEN_PREFIX}${entropy}`;
}

export interface CreatedScimTokenResult {
  id: string;
  orgId: string;
  token: string;
  prefix: string;
  createdAt: Date;
}

/**
 * Generates and stores a new SCIM API token for the specified organization.
 * The raw token is returned once and NEVER stored in the database.
 * Deletes any existing SCIM tokens for the organization to enforce a single active key.
 */
export async function createScimToken(orgId: string): Promise<CreatedScimTokenResult> {
  const rawToken = generateRawScimToken();
  const tokenHash = hashScimToken(rawToken);
  const prefix = rawToken.slice(0, 16);

  // Delete previous tokens for this organization
  await db.delete(scimTokens).where(eq(scimTokens.orgId, orgId));

  const [inserted] = await db
    .insert(scimTokens)
    .values({
      orgId,
      tokenHash,
      prefix,
    })
    .returning();

  return {
    id: inserted.id,
    orgId: inserted.orgId,
    token: rawToken,
    prefix: inserted.prefix || prefix,
    createdAt: inserted.createdAt,
  };
}

export interface ScimTokenMetadata {
  id: string;
  orgId: string;
  prefix: string | null;
  lastUsedAt: Date | null;
  createdAt: Date;
}

/**
 * Retrieves metadata for the active SCIM token belonging to an organization.
 * Never exposes raw tokens or token hashes.
 */
export async function getScimTokenForOrg(orgId: string): Promise<ScimTokenMetadata | null> {
  const [record] = await db
    .select({
      id: scimTokens.id,
      orgId: scimTokens.orgId,
      prefix: scimTokens.prefix,
      lastUsedAt: scimTokens.lastUsedAt,
      createdAt: scimTokens.createdAt,
    })
    .from(scimTokens)
    .where(eq(scimTokens.orgId, orgId))
    .orderBy(desc(scimTokens.createdAt))
    .limit(1);

  return record || null;
}

/**
 * Revokes a SCIM token by ID for the organization.
 */
export async function revokeScimToken(orgId: string, tokenId?: string): Promise<boolean> {
  const condition = tokenId
    ? and(eq(scimTokens.orgId, orgId), eq(scimTokens.id, tokenId))
    : eq(scimTokens.orgId, orgId);

  const deleted = await db.delete(scimTokens).where(condition).returning({ id: scimTokens.id });

  return deleted.length > 0;
}

export interface VerifyScimAuthResult {
  valid: boolean;
  org?: Org;
  error?: string;
  statusCode?: number;
}

/**
 * Extracts Bearer token from the HTTP Authorization header.
 */
export function extractBearerToken(req: NextRequest): string | null {
  const authHeader = req.headers.get("authorization") || req.headers.get("Authorization");
  if (!authHeader) return null;

  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

/**
 * Verifies a SCIM Bearer token against an organization.
 * Validates:
 * 1. Bearer token format (`do_scim_...`)
 * 2. SHA-256 hash match via constant-time comparison
 * 3. Organization existence and non-deleted status
 * 4. Enterprise plan requirement (`org.plan === 'enterprise'`)
 */
export async function verifyScimToken(
  rawToken: string | null,
  expectedOrgId: string
): Promise<VerifyScimAuthResult> {
  if (!rawToken || typeof rawToken !== "string" || !rawToken.startsWith(SCIM_TOKEN_PREFIX)) {
    return {
      valid: false,
      error: "Unauthorized: Invalid or missing SCIM Bearer token",
      statusCode: 401,
    };
  }

  const computedHash = hashScimToken(rawToken);

  try {
    // 1. Fetch organization first
    const [org] = await db
      .select()
      .from(orgs)
      .where(and(eq(orgs.id, expectedOrgId), isNull(orgs.deletedAt)))
      .limit(1);

    if (!org) {
      return {
        valid: false,
        error: "Organization not found",
        statusCode: 404,
      };
    }

    // 2. Enterprise Tier Guard
    if (org.plan !== "enterprise") {
      return {
        valid: false,
        error: "Forbidden: SCIM 2.0 directory sync requires an active Enterprise subscription",
        statusCode: 403,
      };
    }

    // 3. Query token record
    const [tokenRecord] = await db
      .select()
      .from(scimTokens)
      .where(and(eq(scimTokens.orgId, expectedOrgId), eq(scimTokens.tokenHash, computedHash)))
      .limit(1);

    if (!tokenRecord) {
      return {
        valid: false,
        error: "Unauthorized: Invalid SCIM Bearer token",
        statusCode: 401,
      };
    }

    // 4. Constant-time timingSafeEqual comparison against in-memory buffer
    const tokenHashBuf = Buffer.from(tokenRecord.tokenHash, "utf-8");
    const computedHashBuf = Buffer.from(computedHash, "utf-8");

    if (
      tokenHashBuf.length !== computedHashBuf.length ||
      !crypto.timingSafeEqual(tokenHashBuf, computedHashBuf)
    ) {
      return {
        valid: false,
        error: "Unauthorized: Invalid SCIM Bearer token",
        statusCode: 401,
      };
    }

    // 5. Update last_used_at timestamp asynchronously
    db.update(scimTokens)
      .set({ lastUsedAt: new Date(), updatedAt: new Date() })
      .where(eq(scimTokens.id, tokenRecord.id))
      .catch(() => {
        // Fail open on background logging error
      });

    return {
      valid: true,
      org,
    };
  } catch {
    return {
      valid: false,
      error: "Internal server error verifying SCIM token",
      statusCode: 500,
    };
  }
}

export interface ScimUserResponse {
  schemas: [typeof SCIM_USER_SCHEMA];
  id: string;
  userName: string;
  name: {
    formatted: string;
    familyName?: string;
    givenName?: string;
  };
  emails: Array<{
    value: string;
    type: string;
    primary: boolean;
  }>;
  active: boolean;
  meta: {
    resourceType: "User";
    created: string;
    lastModified: string;
    location: string;
  };
}

export interface ScimListResponse<T> {
  schemas: [typeof SCIM_LIST_RESPONSE_SCHEMA];
  totalResults: number;
  startIndex: number;
  itemsPerPage: number;
  Resources: T[];
}

export interface ScimErrorResponse {
  schemas: [typeof SCIM_ERROR_SCHEMA];
  status: string;
  detail: string;
  scimType?: string;
}

/**
 * Resolves the public base URL for SCIM resource locations.
 */
export function getScimBaseUrl(req?: NextRequest): string {
  if (req) {
    const proto = req.headers.get("x-forwarded-proto") || "https";
    const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
    if (host) {
      return `${proto}://${host}`;
    }
  }
  return process.env.NEXT_PUBLIC_APP_URL || "https://devorbit.app";
}

/**
 * Formats a DevOrbit User record to the SCIM 2.0 User schema specification.
 */
export function toScimUser(
  user: User,
  orgId: string,
  baseUrl = "https://devorbit.app",
  active = true
): ScimUserResponse {
  const nameParts = (user.githubUsername || "").split(/[\s._-]+/).filter(Boolean);
  const givenName = nameParts[0] || user.githubUsername;
  const familyName = nameParts.length > 1 ? nameParts.slice(1).join(" ") : "";

  return {
    schemas: [SCIM_USER_SCHEMA],
    id: user.id,
    userName: user.email || user.githubUsername,
    name: {
      formatted: user.githubUsername || user.email,
      givenName,
      familyName,
    },
    emails: [
      {
        value: user.email,
        type: "work",
        primary: true,
      },
    ],
    active,
    meta: {
      resourceType: "User",
      created: user.createdAt.toISOString(),
      lastModified: user.updatedAt.toISOString(),
      location: `${baseUrl}/api/scim/v2/${orgId}/Users/${user.id}`,
    },
  };
}

/**
 * Creates a standardized SCIM 2.0 HTTP response with the application/scim+json Content-Type.
 */
export function createScimResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {}
): NextResponse {
  return new NextResponse(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": SCIM_CONTENT_TYPE,
      ...headers,
    },
  });
}

/**
 * Creates a standardized SCIM 2.0 Error response.
 */
export function createScimError(
  status: number,
  detail: string,
  scimType?: string
): NextResponse<ScimErrorResponse> {
  const body: ScimErrorResponse = {
    schemas: [SCIM_ERROR_SCHEMA],
    status: String(status),
    detail,
    ...(scimType ? { scimType } : {}),
  };

  return createScimResponse(body, status) as NextResponse<ScimErrorResponse>;
}

export interface ParsedScimFilter {
  field: string;
  operator: string;
  value: string;
}

/**
 * Parses simple SCIM 2.0 filter expressions, e.g.:
 * - `userName eq "john.doe@example.com"`
 * - `emails.value eq "john.doe@example.com"`
 * - `emails[type eq "work"].value eq "john.doe@example.com"`
 */
export function parseScimFilter(filter?: string | null): ParsedScimFilter | null {
  if (!filter || typeof filter !== "string") return null;

  // Match expressions like: field op "value" or field op 'value' or field op value
  const regex = /^\s*([a-zA-Z0-9_.[\]]+)\s+([a-zA-Z]+)\s+["']?([^"']+)["']?\s*$/i;
  const match = filter.trim().match(regex);

  if (!match) return null;

  const [, rawField, operator, value] = match;
  let normalizedField = rawField.toLowerCase();

  // Normalize nested SCIM paths to canonical fields
  if (
    normalizedField === "emails.value" ||
    normalizedField.startsWith("emails[") ||
    normalizedField === "email"
  ) {
    normalizedField = "email";
  } else if (normalizedField === "username" || normalizedField === "name.formatted") {
    normalizedField = "userName";
  }

  return {
    field: normalizedField,
    operator: operator.toLowerCase(),
    value: value.trim(),
  };
}

/**
 * Extracts and normalizes user fields from an incoming SCIM User creation or update payload.
 */
export function parseScimUserPayload(body: any): {
  email: string | null;
  userName: string | null;
  formattedName: string | null;
  givenName: string | null;
  familyName: string | null;
  active: boolean;
} {
  if (!body || typeof body !== "object") {
    return {
      email: null,
      userName: null,
      formattedName: null,
      givenName: null,
      familyName: null,
      active: true,
    };
  }

  let email: string | null = null;
  if (Array.isArray(body.emails) && body.emails.length > 0) {
    const primary = body.emails.find((e: any) => e.primary && typeof e.value === "string");
    email = primary?.value || body.emails[0]?.value || null;
  }

  const userName = typeof body.userName === "string" ? body.userName.trim() : null;

  // If email is not in emails array, check if userName is an email
  if (!email && userName && userName.includes("@")) {
    email = userName;
  }

  const formattedName =
    typeof body.name?.formatted === "string"
      ? body.name.formatted.trim()
      : typeof body.displayName === "string"
        ? body.displayName.trim()
        : null;

  const givenName = typeof body.name?.givenName === "string" ? body.name.givenName.trim() : null;
  const familyName = typeof body.name?.familyName === "string" ? body.name.familyName.trim() : null;

  const active = typeof body.active === "boolean" ? body.active : true;

  return {
    email: email ? email.toLowerCase().trim() : null,
    userName,
    formattedName,
    givenName,
    familyName,
    active,
  };
}
