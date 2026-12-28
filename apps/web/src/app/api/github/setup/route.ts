import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships } from "@/db";
import { getServerSession, createUnauthorizedResponse } from "@/lib/auth-utils";
import { canManageGitHubInstallation } from "@/lib/github/installation-authority";
import {
  bindGitHubInstallation,
  GitHubInstallationConflict,
} from "@/lib/github/installation-binding";
import { createForbiddenResponse } from "@/lib/api-middlewares";
import { toErrorResponse } from "@/lib/exceptions";
import { getUserOrgRole, isValidUuid } from "@/lib/rbac";
import { syncRepositories } from "@/lib/github/sync";
import { dispatchRepoIngestion } from "@/app/api/repos/[repoId]/ingest/route";

export const dynamic = "force-dynamic";

/**
 * GET /api/github/setup
 *
 * Setup Callback Receiver for GitHub App Onboarding (Task 169).
 * GitHub redirects the user back to this endpoint after they approve the installation:
 * e.g., /api/github/setup?installation_id=123456&setup_action=install
 *
 * Security & Workflow:
 * 1. Cross-Tenant Hijacking Prevention: Strictly verifies the active DevOrbit session.
 *    If unauthenticated, rejects with 401 Unauthorized immediately.
 * 2. Validates incoming installation_id.
 * 3. Resolves user's target organization and enforces strict Owner role authorization.
 * 4. Links the installation to the target org, rejecting an existing cross-org binding.
 * 5. Calls repository synchronization utility (syncRepositories) to fetch and upsert
 *    authorized repositories into the DevOrbit database.
 * 6. Redirects user to /dashboard/[orgSlug]/settings/github?sync=success,
 *    or back to /onboarding?step=3 when the install came from the
 *    self-serve wizard (Task 170, devorbit_onboarding_flow cookie).
 */
export async function GET(req: NextRequest): Promise<Response> {
  const url = new URL(req.url);
  const searchParams = url.searchParams;
  const rawInstallationId = searchParams.get("installation_id")?.trim();

  // 1. Cross-Tenant Hijacking Prevention: Strict DevOrbit session verification
  const sessionData = await getServerSession(req);
  if (!sessionData?.user?.id) {
    return createUnauthorizedResponse(
      "Unauthorized: Active DevOrbit session required to link GitHub App installation"
    );
  }

  const userId = sessionData.user.id;

  // 2. Validate installation_id parameter
  if (!rawInstallationId) {
    return NextResponse.json(
      { error: "Bad Request: Missing required installation_id parameter" },
      { status: 400 }
    );
  }

  // 3. Extract user's active org_id and verify owner role
  const explicitOrgId =
    searchParams.get("org_id")?.trim() ||
    searchParams.get("orgId")?.trim() ||
    searchParams.get("state")?.trim() ||
    req.cookies.get("devorbit_active_org_id")?.value?.trim();

  let targetOrg: { id: string; slug: string } | null = null;

  if (explicitOrgId) {
    if (!isValidUuid(explicitOrgId)) {
      return createForbiddenResponse("Forbidden: Invalid organization identifier");
    }

    // IDOR & RBAC: Verify user holds 'owner' role in the specified organization
    const role = await getUserOrgRole(userId, explicitOrgId);
    if (role !== "owner") {
      return createForbiddenResponse(
        "Forbidden: Organization owner role required to configure GitHub App installation"
      );
    }

    const [foundOrg] = await db
      .select({ id: orgs.id, slug: orgs.slug })
      .from(orgs)
      .where(eq(orgs.id, explicitOrgId))
      .limit(1);

    if (!foundOrg) {
      return NextResponse.json({ error: "Organization not found" }, { status: 404 });
    }

    targetOrg = foundOrg;
  } else {
    // Look up organizations where caller is an owner
    const ownedOrgs = await db
      .select({ id: orgs.id, slug: orgs.slug })
      .from(orgMemberships)
      .innerJoin(orgs, eq(orgMemberships.orgId, orgs.id))
      .where(and(eq(orgMemberships.userId, userId), eq(orgMemberships.role, "owner")))
      .limit(1);

    if (!ownedOrgs || ownedOrgs.length === 0) {
      return createForbiddenResponse(
        "Forbidden: Organization owner role required to configure GitHub App installation"
      );
    }

    targetOrg = ownedOrgs[0];
  }

  if (!(await canManageGitHubInstallation(userId, rawInstallationId))) {
    return createForbiddenResponse("Forbidden: GitHub installation administrator required");
  }

  // 4. Update the organization record with the active github_installation_id
  try {
    await bindGitHubInstallation(targetOrg.id, rawInstallationId);
  } catch (dbError) {
    if (dbError instanceof GitHubInstallationConflict) return toErrorResponse(dbError, req);
    console.error("[GitHub Setup] Failed to update org githubInstallationId:", dbError);
    return NextResponse.json(
      { error: "Internal Server Error: Failed to update organization record" },
      { status: 500 }
    );
  }

  // 5. Ingest, sync, and configure authorized repositories
  // Task 170: when the install was launched from the self-serve onboarding
  // wizard (devorbit_onboarding_flow cookie), return to Step 3 (select plan)
  // instead of the settings page. Refresh-safe: the wizard page re-derives
  // the step from the freshly-linked org record.
  const onboardingReturn = req.cookies.get("devorbit_onboarding_flow")?.value === "1";
  const successUrl = onboardingReturn
    ? `/onboarding?step=3&orgId=${targetOrg.id}`
    : `/dashboard/${targetOrg.slug}/settings/github?sync=success`;
  const errorUrl = onboardingReturn
    ? `/onboarding?step=3&orgId=${targetOrg.id}`
    : `/dashboard/${targetOrg.slug}/settings/github?sync=error`;
  try {
    const syncResult = await syncRepositories(rawInstallationId, targetOrg.id);
    if (!syncResult.success) {
      console.warn(
        `[GitHub Setup] Repo sync partially failed for org ${targetOrg.slug}:`,
        syncResult.error
      );
    } else if (syncResult.repos && syncResult.repos.length > 0) {
      // Task 172: Kick off initial codebase ingestion pipeline in background for newly imported repos
      for (const repo of syncResult.repos) {
        void dispatchRepoIngestion({
          repoId: repo.id,
          orgId: targetOrg.id,
          userId,
        }).catch((err) => {
          console.error(
            `[GitHub Setup] Background ingestion dispatch failed for repo ${repo.id}:`,
            err
          );
        });
      }
    }
  } catch (syncError) {
    console.error(`[GitHub Setup] Error during repository synchronization:`, syncError);
    // Even if repo sync had an issue, installation ID is recorded; redirect with notice
    const errorRedirect = NextResponse.redirect(new URL(errorUrl, req.url));
    if (onboardingReturn) {
      errorRedirect.cookies.set("devorbit_onboarding_flow", "", { path: "/", maxAge: 0 });
    }
    return errorRedirect;
  }

  // 6. Completion Redirect back to DevOrbit dashboard settings
  const successRedirect = NextResponse.redirect(new URL(successUrl, req.url));
  if (onboardingReturn) {
    successRedirect.cookies.set("devorbit_onboarding_flow", "", { path: "/", maxAge: 0 });
  }
  return successRedirect;
}
