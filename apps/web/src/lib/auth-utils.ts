import { headers } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { auth } from "./auth";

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
 * Helper to construct a standardized 401 Unauthorized JSON response.
 */
export function createUnauthorizedResponse(
  message = "Unauthorized: Authentication required"
): NextResponse<{ error: string }> {
  return NextResponse.json({ error: message }, { status: 401 });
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
 * Extracts and verifies the current session using Better Auth's server-side session lookup.
 * Fails closed: returns `null` on any missing session, expired token, or unexpected exception.
 */
export async function getServerSession(
  context?: RequestHeadersContext
): Promise<AuthSessionData | null> {
  try {
    const reqHeaders = await extractHeaders(context);
    const session = await auth.api.getSession({
      headers: reqHeaders,
    });

    if (!session || !session.user || !session.user.id) {
      return null;
    }

    return session;
  } catch {
    // Fail closed on any DB error, timeout, or parsing failure
    return null;
  }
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
