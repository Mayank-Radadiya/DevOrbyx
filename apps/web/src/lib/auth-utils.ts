import { headers } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, users } from "@/db";
import { auth } from "./auth";
import { verifyPersonalAccessToken } from "./pat";
import { readRequestSession } from "./request-session";

/**
 * Type definitions inferred from the Better Auth server instance
 */
export type AuthSessionData = NonNullable<Awaited<ReturnType<typeof auth.api.getSession>>>;
export type AuthUser = AuthSessionData["user"];
export type AuthSession = AuthSessionData["session"];

export type RequestHeadersContext = Headers | HeadersInit | Request | NextRequest | undefined;

/**
 * Custom error thrown when authentication is missing or invalid.
 * Defaults to HTTP 401 Unauthorized status.
 */
export class UnauthorizedError extends Error {
  readonly status = 401;

  constructor(message = "Unauthorized: Authentication required") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

/**
 * Custom error thrown when user lacks super-admin authorization.
 * Defaults to HTTP 403 Forbidden status.
 */
export class ForbiddenError extends Error {
  readonly status = 403;

  constructor(message = "Forbidden: Super-admin privileges required") {
    super(message);
    this.name = "ForbiddenError";
  }
}

/**
 * Helper to construct a standardized 401 Unauthorized JSON response.
 */
export function createUnauthorizedResponse(
  message = "Unauthorized: Authentication required"
): NextResponse<{ error: string }> {
  return NextResponse.json({ error: message }, { status: 401 });
}

/**
 * Helper to construct a standardized 403 Forbidden JSON response.
 */
export function createForbiddenResponse(
  message = "Forbidden: Super-admin privileges required"
): NextResponse<{ error: string }> {
  return NextResponse.json({ error: message }, { status: 403 });
}

/**
 * Safely resolves request headers from various possible inputs
 * (Request, NextRequest, Headers object, raw HeadersInit, or Next.js headers() fallback).
 */
export async function extractHeaders(context?: RequestHeadersContext): Promise<Headers> {
  if (context) {
    if (context instanceof Headers) {
      return context;
    }
    if ("headers" in context && context.headers instanceof Headers) {
      return context.headers;
    }
    if (typeof context === "object") {
      try {
        return new Headers(context as HeadersInit);
      } catch {
        // Fall back if headers constructor fails
      }
    }
  }

  // Next.js App Router context fallback
  try {
    const resolved = await headers();
    return resolved;
  } catch {
    return new Headers();
  }
}

/**
 * Extracts and verifies the current session using Personal Access Tokens (PAT)
 * or Better Auth's server-side session lookup.
 * Fails closed: returns `null` on any missing session, expired token, or unexpected exception.
 */
export async function getServerSession(
  context?: RequestHeadersContext
): Promise<AuthSessionData | null> {
  try {
    const reqHeaders = await extractHeaders(context);
    const requestSession = await readRequestSession(reqHeaders);
    if (requestSession) return requestSession;

    // 1. Check for Personal Access Token (PAT) in Authorization: Bearer header
    const authHeader = reqHeaders.get("authorization");
    if (authHeader) {
      const match = authHeader.match(/^Bearer\s+(do_pat_[a-zA-Z0-9_]+)$/i);
      if (match && match[1]) {
        const rawPat = match[1];
        const verified = await verifyPersonalAccessToken(rawPat);
        if (verified) {
          const { user, token } = verified;
          const authUser = {
            id: user.id,
            email: user.email,
            name: user.githubUsername,
            image: user.avatarUrl ?? null,
            emailVerified: user.emailVerified,
            avatarUrl: user.avatarUrl ?? null,
            githubId: user.githubId,
            githubUsername: user.githubUsername,
            tosAcceptedAt: user.tosAcceptedAt,
            privacyAcceptedAt: user.privacyAcceptedAt,
            legalDocumentVersion: user.legalDocumentVersion,
            createdAt: user.createdAt,
            updatedAt: user.updatedAt,
          } as unknown as AuthUser;

          const authSession = {
            id: `pat_${token.id}`,
            userId: user.id,
            token: token.tokenHash,
            expiresAt: token.expiresAt ?? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
            createdAt: token.createdAt,
            updatedAt: token.lastUsedAt ?? token.createdAt,
            ipAddress: "",
            userAgent: "Personal Access Token (PAT)",
          } as unknown as AuthSession;

          return {
            user: authUser,
            session: authSession,
          };
        }

        // If an explicit do_pat_ token was provided and failed verification, fail closed
        return null;
      }
    }

    // 2. Fall back to Better Auth server session
    const session = await auth.api.getSession({
      headers: reqHeaders,
    });

    if (!session?.user?.id || session.user.deletedAt) {
      return null;
    }

    return session;
  } catch {
    // Fail closed on any DB error, timeout, or parsing failure
    return null;
  }
}

/**
 * Returns the currently authenticated user (from browser session or PAT), or null if unauthenticated.
 */
export async function getCurrentUser(context?: RequestHeadersContext): Promise<AuthUser | null> {
  const session = await getServerSession(context);
  return session?.user ?? null;
}

/**
 * Strict authentication guard for Next.js App Router API routes, Server Actions, and Server Components.
 *
 * Validates the session from incoming request headers.
 * - If valid, returns the authenticated session data with guaranteed `user.id`.
 * - If invalid, expired, missing, or in case of any server error, explicitly throws `UnauthorizedError`.
 */
export async function requireUser(context?: RequestHeadersContext): Promise<AuthSessionData> {
  try {
    const session = await getServerSession(context);

    if (!session) {
      throw new UnauthorizedError("Unauthorized: Missing or invalid session");
    }

    return session;
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      throw error;
    }
    // Fail closed
    throw new UnauthorizedError("Unauthorized: Session validation failed");
  }
}

/**
 * Route handler wrapper type for authenticated API endpoints.
 */
export type AuthenticatedRouteHandler = (
  req: NextRequest,
  ctx: {
    user: AuthUser;
    session: AuthSession;
    params?: Promise<Record<string, string | string[]>> | Record<string, string | string[]>;
  }
) => Promise<Response> | Response;

/**
 * Higher-order function wrapping Next.js App Router route handlers with automatic authentication.
 * Automatically catches authentication errors and returns a fail-closed 401 response.
 */
export function withAuth(handler: AuthenticatedRouteHandler) {
  return async (
    req: NextRequest,
    routeProps?: {
      params?: Promise<Record<string, string | string[]>> | Record<string, string | string[]>;
    }
  ): Promise<Response> => {
    try {
      const { user, session } = await requireUser(req);
      return await handler(req, {
        user,
        session,
        params: routeProps?.params,
      });
    } catch (error) {
      const message = error instanceof UnauthorizedError ? error.message : "Unauthorized";
      return createUnauthorizedResponse(message);
    }
  };
}

/**
 * Checks whether a given user ID is a super admin directly in the database.
 * Fails closed on any error.
 */
export async function checkIsSuperAdmin(userId: string): Promise<boolean> {
  if (!userId) return false;
  try {
    const [row] = await db
      .select({ isSuperAdmin: users.isSuperAdmin })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return row?.isSuperAdmin === true;
  } catch {
    return false;
  }
}

/**
 * Strict super-admin authorization guard for Next.js App Router Server Components,
 * Server Actions, and API routes.
 *
 * Verifies that the requesting user is authenticated AND has isSuperAdmin === true
 * in the authoritative database record (Zero-Trust).
 *
 * Throws UnauthorizedError (401) if unauthenticated, or ForbiddenError (403) if not super admin.
 */
export async function requireSuperAdmin(context?: RequestHeadersContext): Promise<AuthSessionData> {
  const session = await requireUser(context);

  const isSuper = await checkIsSuperAdmin(session.user.id);
  if (!isSuper) {
    throw new ForbiddenError("Forbidden: Super-admin privileges required");
  }

  return session;
}

/**
 * Higher-order function wrapping Next.js App Router route handlers with automatic super-admin authorization.
 * Automatically catches authentication/authorization errors and returns 401/403 fail-closed responses.
 */
export function withSuperAdmin(handler: AuthenticatedRouteHandler) {
  return async (
    req: NextRequest,
    routeProps?: {
      params?: Promise<Record<string, string | string[]>> | Record<string, string | string[]>;
    }
  ): Promise<Response> => {
    try {
      const { user, session } = await requireSuperAdmin(req);
      return await handler(req, {
        user,
        session,
        params: routeProps?.params,
      });
    } catch (error) {
      if (error instanceof ForbiddenError) {
        return createForbiddenResponse(error.message);
      }
      const message = error instanceof UnauthorizedError ? error.message : "Unauthorized";
      return createUnauthorizedResponse(message);
    }
  };
}
