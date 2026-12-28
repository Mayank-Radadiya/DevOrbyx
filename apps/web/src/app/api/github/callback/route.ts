import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, orgs, orgMemberships, orgUsage } from "@/db";
import { getServerSession } from "@/lib/auth-utils";
import { canManageGitHubInstallation } from "@/lib/github/installation-authority";
import {
  bindGitHubInstallation,
  GitHubInstallationConflict,
  withGitHubInstallationBinding,
} from "@/lib/github/installation-binding";
import { createForbiddenResponse } from "@/lib/api-middlewares";
import { toErrorResponse } from "@/lib/exceptions";
import {
  getUserOrgRole,
  hasRequiredRole,
  isValidUuid,
  invalidateUserMembershipsCache,
} from "@/lib/rbac";
import { slugify } from "@/lib/validations/org";

export const dynamic = "force-dynamic";

/**
 * GET /api/github/callback
 *
 * GitHub App Installation Callback Route.
 * Receives the browser redirect after a user installs or updates the DevOrbit GitHub App.
 *
 * Workflow:
 * 1. Authenticates caller session (redirects unauthenticated users to /sign-in).
 * 2. Extracts `installation_id` and optional `state` (orgId) from query params.
 * 3. Handles cancellation / missing `installation_id` gracefully.
 * 4. Branch A (UI Install with `state`): Verifies caller has owner/maintainer role in org (IDOR protection),
 *    updates `orgs.github_installation_id`, and redirects to `/dashboard/[orgSlug]/repos/connect`.
 * 5. Branch B (Marketplace Install without `state`): Transactionally provisions a new org with owner
 *    membership and the associated `installation_id`, then redirects to `/dashboard/[newOrgSlug]/repos/connect`.
 */
export async function GET(req: NextRequest): Promise<Response> {
  const url = new URL(req.url);
  const searchParams = url.searchParams;
  const rawInstallationId = searchParams.get("installation_id")?.trim();
  const rawState = searchParams.get("state")?.trim();

  // 1. Session Authentication Enforcement
  const sessionData = await getServerSession(req);
  if (!sessionData || !sessionData.user || !sessionData.user.id) {
    const signInUrl = new URL("/sign-in", req.url);
    signInUrl.searchParams.set("callbackUrl", url.pathname + url.search);
    return NextResponse.redirect(signInUrl);
  }

  const { user } = sessionData;

  // 2. Handle missing installation_id (e.g. user cancelled GitHub flow)
  if (!rawInstallationId) {
    if (rawState && isValidUuid(rawState)) {
      try {
        const role = await getUserOrgRole(user.id, rawState);
        if (!role || !hasRequiredRole(role, "maintainer")) {
          return NextResponse.redirect(new URL("/dashboard?error=installation_cancelled", req.url));
        }
        const [targetOrg] = await db
          .select({ slug: orgs.slug })
          .from(orgs)
          .where(eq(orgs.id, rawState))
          .limit(1);

        if (targetOrg?.slug) {
          return NextResponse.redirect(
            new URL(`/dashboard/${targetOrg.slug}/settings?error=installation_cancelled`, req.url)
          );
        }
      } catch {
        // Fall back to general dashboard if DB error occurs
      }
    }
    return NextResponse.redirect(new URL("/dashboard?error=installation_cancelled", req.url));
  }

  // 3. Logic Branch A: `state` is present (Installed from DevOrbit UI)
  if (rawState) {
    // Validate UUID format to prevent injection / malformed lookups
    if (!isValidUuid(rawState)) {
      return createForbiddenResponse("Forbidden: Invalid organization context");
    }

    const orgId = rawState;

    // IDOR Protection: Verify caller has 'owner' or 'maintainer' role in target organization
    const userRole = await getUserOrgRole(user.id, orgId);
    if (!userRole || !hasRequiredRole(userRole, "maintainer")) {
      return createForbiddenResponse(
        "Forbidden: Insufficient permissions to link GitHub App installation to this organization"
      );
    }

    // Look up target organization
    let targetOrg;
    try {
      const [foundOrg] = await db
        .select({ id: orgs.id, slug: orgs.slug })
        .from(orgs)
        .where(eq(orgs.id, orgId))
        .limit(1);

      targetOrg = foundOrg;
    } catch {
      return NextResponse.json(
        { error: "Database error retrieving organization" },
        { status: 500 }
      );
    }

    if (!targetOrg) {
      return NextResponse.json({ error: "Organization not found" }, { status: 404 });
    }

    if (!(await canManageGitHubInstallation(user.id, rawInstallationId))) {
      return createForbiddenResponse("Forbidden: GitHub installation administrator required");
    }

    // Update org with installation_id (re-installations cleanly overwrite previous ID)
    try {
      await bindGitHubInstallation(orgId, rawInstallationId);
    } catch (error) {
      if (error instanceof GitHubInstallationConflict) return toErrorResponse(error, req);
      return NextResponse.json(
        { error: "Failed to update organization installation ID" },
        { status: 500 }
      );
    }

    return NextResponse.redirect(
      new URL(`/dashboard/${targetOrg.slug}/repos/connect?tab=available`, req.url)
    );
  }

  if (!(await canManageGitHubInstallation(user.id, rawInstallationId))) {
    return createForbiddenResponse("Forbidden: GitHub installation administrator required");
  }

  // 4. Logic Branch B: `state` is missing (Installed from GitHub Marketplace)
  const username =
    (user as { githubUsername?: string }).githubUsername ||
    user.name ||
    user.email?.split("@")[0] ||
    "User";

  const orgName = `${username}'s Org`;
  const baseSlug = slugify(username) || "devorbit-org";

  try {
    const newOrg = await withGitHubInstallationBinding(rawInstallationId, null, async (tx) => {
      // Find candidate slug or generate unique suffix
      let uniqueSlug = baseSlug;
      const [existing] = await tx
        .select({ id: orgs.id })
        .from(orgs)
        .where(eq(orgs.slug, uniqueSlug))
        .limit(1);

      if (existing) {
        uniqueSlug = `${baseSlug}-${Math.random().toString(36).substring(2, 7)}`;
      }

      // Create new organization with installation ID
      const [createdOrg] = await tx
        .insert(orgs)
        .values({
          name: orgName,
          slug: uniqueSlug,
          githubInstallationId: rawInstallationId,
        })
        .returning();

      // Assign current user as owner in org_memberships
      await tx.insert(orgMemberships).values({
        orgId: createdOrg.id,
        userId: user.id,
        role: "owner",
      });

      // Initialize org_usage metering row
      await tx.insert(orgUsage).values({
        orgId: createdOrg.id,
        activeRepos: 0,
        monthlyPrReviews: 0,
        monthlyChatQueries: 0,
        billingCycleStart: new Date(),
      });

      return createdOrg;
    });

    // Refresh the owner's cached memberships so the provisioned org appears instantly
    await invalidateUserMembershipsCache(user.id);

    // Prompt the owner to name their freshly provisioned organization before continuing
    return NextResponse.redirect(new URL(`/dashboard/${newOrg.slug}/welcome`, req.url));
  } catch (error) {
    if (error instanceof GitHubInstallationConflict) return toErrorResponse(error, req);
    console.error("[GitHub callback] Marketplace provisioning failed", error);
    return NextResponse.json(
      {
        error: "Failed to provision organization from Marketplace installation",
      },
      { status: 500 }
    );
  }
}
