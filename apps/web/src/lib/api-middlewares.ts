import { NextResponse, type NextRequest } from "next/server";
import {
  requireUser,
  UnauthorizedError,
  createUnauthorizedResponse,
  type AuthUser,
  type AuthSession,
} from "./auth-utils";
import { getUserOrgRole, hasRequiredRole, isValidUuid, type OrgRole } from "./rbac";

/**
 * Route parameter context types supporting both synchronous param objects
 * and asynchronous Promise-wrapped params introduced in modern Next.js App Router (Next.js 15+).
 */
export type RouteParams =
  | Promise<Record<string, string | string[] | undefined>>
  | Record<string, string | string[] | undefined>
  | undefined;

/**
 * Context object passed to RBAC-protected API route handlers.
 * Guarantees authenticated user identity, active session, verified orgId, and active role.
 */
export type RoleProtectedContext = {
  user: AuthUser;
  session: AuthSession;
  orgId: string;
  userRole: OrgRole;
  params?: Record<string, string | string[] | undefined>;
};

/**
 * Handler function signature for RBAC-protected API route endpoints.
 */
export type RoleProtectedHandler = (
  req: NextRequest,
  ctx: RoleProtectedContext
) => Promise<Response> | Response;

/**
 * Custom error thrown when a user lacks sufficient RBAC privileges or accesses an invalid org.
 * Defaults to HTTP 403 Forbidden status.
 */
export class ForbiddenError extends Error {
  readonly status = 403;

  constructor(message = "Forbidden: Insufficient permissions") {
    super(message);
    this.name = "ForbiddenError";
  }
}

/**
 * Helper to construct a standardized 403 Forbidden JSON response.
 */
export function createForbiddenResponse(
  message = "Forbidden: Insufficient permissions"
): NextResponse<{ error: string }> {
  return NextResponse.json({ error: message }, { status: 403 });
}

function getExplicitOrgParam(params: Awaited<RouteParams>) {
  return params?.orgId ?? params?.org_id ?? params?.organizationId;
}

/**
 * Safely extracts and validates an organization UUID from route parameters.
 *
 * Enforces strict RFC-4122 UUID validation to fail closed against injection / malformed input.
 *
 * @param params - Route parameter object or Promise
 * @returns Promise<string | null> - Validated UUID string or null
 */
export async function extractOrgId(params?: RouteParams): Promise<string | null> {
  if (!params) {
    return null;
  }

  try {
    const resolvedParams = await Promise.resolve(params);
    if (!resolvedParams) {
      return null;
    }

    const explicitOrg = getExplicitOrgParam(resolvedParams);
    if (explicitOrg !== undefined) {
      // An explicit org is the authorization boundary. Invalid values must fail closed here.
      const candidate = Array.isArray(explicitOrg) ? explicitOrg[0] : explicitOrg;
      return candidate && isValidUuid(candidate) ? candidate : null;
    }

    const rawParam = resolvedParams.id;
    const candidate = Array.isArray(rawParam) ? rawParam[0] : rawParam;
    if (candidate && isValidUuid(candidate)) {
      return candidate;
    }

    const rawRunId = resolvedParams.runId || resolvedParams.run_id;
    const runIdCandidate = Array.isArray(rawRunId) ? rawRunId[0] : rawRunId;
    if (runIdCandidate && isValidUuid(runIdCandidate)) {
      try {
        const { db, repos, runs } = await import("@/db");
        const { eq } = await import("drizzle-orm");
        const [row] = await db
          .select({ orgId: repos.orgId })
          .from(runs)
          .innerJoin(repos, eq(runs.repoId, repos.id))
          .where(eq(runs.id, runIdCandidate))
          .limit(1);
        if (row?.orgId) {
          return row.orgId;
        }
      } catch {
        // Fail closed
      }
    }

    const rawRepoId = resolvedParams.repoId || resolvedParams.repo_id;
    const repoIdCandidate = Array.isArray(rawRepoId) ? rawRepoId[0] : rawRepoId;
    if (repoIdCandidate && isValidUuid(repoIdCandidate)) {
      try {
        const { db, repos } = await import("@/db");
        const { eq } = await import("drizzle-orm");
        const [row] = await db
          .select({ orgId: repos.orgId })
          .from(repos)
          .where(eq(repos.id, repoIdCandidate))
          .limit(1);
        if (row?.orgId) {
          return row.orgId;
        }
      } catch {
        // Fail closed
      }
    }

    return null;
  } catch {
    // Fail closed on params resolution error
    return null;
  }
}

/**
 * Higher-Order Function (HOF) wrapping Next.js App Router route handlers with RBAC authorization.
 *
 * Execution flow:
 * 1. Authenticates session via `requireUser(req)` -> returns 401 if unauthenticated.
 * 2. Extracts and validates `orgId` from route context -> returns 403 if missing / malformed.
 * 3. Reads the current role in an active organization -> returns 403 if unauthorized.
 * 4. Verifies role meets or exceeds `requiredRole` in hierarchy -> returns 403 if unauthorized.
 * 5. Passes verified `{ user, session, orgId, userRole, params }` to the inner handler.
 *
 * @param requiredRole - Minimum required OrgRole ('owner' | 'maintainer' | 'contributor' | 'viewer')
 * @param handler - Core API route handler function
 */
export function withRole(requiredRole: OrgRole, handler: RoleProtectedHandler) {
  return authorizeRole(requiredRole, handler, false);
}

/** Authorizes resource aliases and enforces their owning org's IP allowlist. */
export function withResourceRole(requiredRole: OrgRole, handler: RoleProtectedHandler) {
  return authorizeRole(requiredRole, handler, true);
}

function authorizeRole(
  requiredRole: OrgRole,
  handler: RoleProtectedHandler,
  resourceScoped: boolean
) {
  return async (req: NextRequest, routeProps?: { params?: RouteParams }): Promise<Response> => {
    // 1. Session Authentication Check
    let sessionData;
    try {
      sessionData = await requireUser(req);
    } catch (error) {
      const message =
        error instanceof UnauthorizedError
          ? error.message
          : "Unauthorized: Authentication required";
      return createUnauthorizedResponse(message);
    }

    const { user, session } = sessionData;

    // 2. Resolve route params & Extract Org Context
    let resolvedParams: Record<string, string | string[] | undefined> | undefined;
    try {
      if (routeProps?.params) {
        resolvedParams = await Promise.resolve(routeProps.params);
      }
    } catch {
      return createForbiddenResponse("Forbidden: Malformed request parameters");
    }

    // A handler can also be mounted under an explicit org path, where the proxy checks its IP policy.
    // Preserve that path's org boundary, including rejection of malformed org params.
    const isResourceAlias = resourceScoped && getExplicitOrgParam(resolvedParams) === undefined;
    let orgParams = resolvedParams;
    let resourceNotFound: string | undefined;
    if (isResourceAlias) {
      const runId = resolvedParams?.runId || resolvedParams?.run_id;
      const repoId = resolvedParams?.repoId || resolvedParams?.repo_id;
      const rawId = runId || repoId;
      if (isValidUuid(Array.isArray(rawId) ? rawId[0] : rawId)) {
        resourceNotFound = runId ? "Run not found" : "Repository not found in organization";
      }
      orgParams = runId ? { runId } : { repoId };
    }

    const orgId = await extractOrgId(orgParams);
    if (!orgId) {
      if (resourceNotFound) return NextResponse.json({ error: resourceNotFound }, { status: 404 });
      return createForbiddenResponse("Forbidden: Missing or invalid organization context");
    }

    // 3. RBAC Permission Evaluation (Fail closed on DB error or missing role)
    let userRole: OrgRole | null = null;
    try {
      userRole = await getUserOrgRole(user.id, orgId);
    } catch {
      return createForbiddenResponse("Forbidden: Authorization evaluation failed");
    }

    if (!userRole && resourceNotFound) {
      return NextResponse.json({ error: resourceNotFound }, { status: 404 });
    }
    if (!userRole || !hasRequiredRole(userRole, requiredRole)) {
      return createForbiddenResponse("Forbidden: Insufficient permissions");
    }

    if (isResourceAlias) {
      const { enforceOrgIpAllowlist } = await import("./ip-allowlist");
      const denial = await enforceOrgIpAllowlist(req, orgId);
      if (denial) return denial;
    }

    // 4. Authorized Route Execution (safely mapped and sanitized on unhandled error)
    try {
      return await handler(req, {
        user,
        session,
        orgId,
        userRole,
        params: resolvedParams,
      });
    } catch (error: unknown) {
      const { toErrorResponse } = await import("./exceptions");
      return toErrorResponse(error, req, { userId: user.id });
    }
  };
}
