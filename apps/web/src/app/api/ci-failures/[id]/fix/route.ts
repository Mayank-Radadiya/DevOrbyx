import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, ciFailures, repos } from "@/db";
import { requireUser, createUnauthorizedResponse } from "@/lib/auth-utils";
import { createForbiddenResponse, type RouteParams } from "@/lib/api-middlewares";
import { enforceOrgIpAllowlist } from "@/lib/ip-allowlist";
import { getUserOrgRole, hasRequiredRole, isValidUuid } from "@/lib/rbac";
import { checkMultiRateLimit, createRateLimitResponse } from "@/lib/rate-limit";
import { dispatchCiFix } from "@/lib/ci/ci-fix-service";

export const dynamic = "force-dynamic";

/**
 * POST /api/ci-failures/[id]/fix
 *
 * Task 186: One-click CI fix dispatch.
 * Extracts CI failure logs, creates a synthetic issue, and dispatches the standard
 * autonomous RunWorkflow (Gate A -> Approve -> Execute -> Gate B -> Test -> PR).
 */
export async function POST(
  req: NextRequest,
  routeProps?: {
    params?: RouteParams;
  }
): Promise<Response> {
  // 1. Authentication
  let user;
  try {
    const authData = await requireUser(req);
    user = authData.user;
  } catch {
    return createUnauthorizedResponse("Unauthorized: Authentication required");
  }

  // 2. Validate failure UUID parameter
  const resolvedParams = routeProps?.params ? await Promise.resolve(routeProps.params) : {};
  const rawId = resolvedParams?.id;
  const failureId = Array.isArray(rawId) ? rawId[0] : rawId;

  if (!failureId || !isValidUuid(failureId)) {
    return NextResponse.json({ error: "Invalid CI failure ID format" }, { status: 400 });
  }

  // 3. Find CI failure and associated repo to check org authorization
  const [failureRow] = await db
    .select({
      id: ciFailures.id,
      repoId: ciFailures.repoId,
      status: ciFailures.status,
      orgId: repos.orgId,
      repoActive: repos.isActive,
    })
    .from(ciFailures)
    .innerJoin(repos, eq(ciFailures.repoId, repos.id))
    .where(eq(ciFailures.id, failureId))
    .limit(1);

  const userRole = failureRow ? await getUserOrgRole(user.id, failureRow.orgId) : null;
  if (!failureRow || !failureRow.repoActive || !userRole) {
    return NextResponse.json(
      { error: "CI failure record or repository not found" },
      { status: 404 }
    );
  }

  // 4. RBAC check: Contributor+ role required in the repo's organization
  if (!hasRequiredRole(userRole, "contributor")) {
    return createForbiddenResponse(
      "Forbidden: Contributor permissions required to dispatch AI fixes"
    );
  }

  const denial = await enforceOrgIpAllowlist(req, failureRow.orgId);
  if (denial) return denial;

  // 5. Rate limiting (Task 150)
  if (req.headers.get("x-ratelimit-checked") !== "true") {
    const rlResult = await checkMultiRateLimit([
      { key: `user:${user.id}`, tier: "run_creation", type: "user" },
      { key: `org:${failureRow.orgId}`, tier: "run_creation", type: "org" },
    ]);

    if (!rlResult.allowed) {
      return createRateLimitResponse(
        rlResult,
        "Rate limit exceeded for run creation. Please wait before dispatching new fixes."
      );
    }
  }

  // 6. Dispatch the CI fix (log extraction, truncation, synthetic issue, workflow start)
  const result = await dispatchCiFix({
    ciFailureId: failureRow.id,
    userId: user.id,
  });

  if (!result.success) {
    const statusCode = result.statusCode || 500;
    const isExpired = statusCode === 404 || statusCode === 410;
    return NextResponse.json(
      {
        error: result.error || "Failed to dispatch fix for CI failure",
        code: isExpired ? "LOGS_EXPIRED" : "DISPATCH_FAILED",
      },
      { status: statusCode }
    );
  }

  return NextResponse.json(
    {
      success: true,
      runId: result.runId,
      issueId: result.issueId,
      workflowId: result.workflowId,
    },
    { status: 201 }
  );
}
