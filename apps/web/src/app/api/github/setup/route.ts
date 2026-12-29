import { NextResponse, type NextRequest } from "next/server";
import { getServerSession, createUnauthorizedResponse } from "@/lib/auth-utils";
import {
  canManageGitHubInstallation,
  isGitHubInstallationId,
} from "@/lib/github/installation-authority";
import { bindGitHubInstallation } from "@/lib/github/installation-binding";
import { takeGitHubInstallationContext } from "@/lib/github/installation-context";
import { BadRequestError, ForbiddenError, toErrorResponse } from "@/lib/exceptions";
import { syncRepositories } from "@/lib/github/sync";
import { dispatchRepoIngestion } from "@/app/api/repos/[repoId]/ingest/route";

export const dynamic = "force-dynamic";

/** Links an owner-authorized GitHub installation, then syncs its repositories. */
export async function GET(req: NextRequest): Promise<Response> {
  const session = await getServerSession(req);
  if (!session?.user?.id) {
    return createUnauthorizedResponse(
      "Unauthorized: Active DevOrbit session required to link GitHub App installation"
    );
  }

  const userId = session.user.id;
  const params = req.nextUrl.searchParams;
  const installations = params.getAll("installation_id");
  const installationId = installations[0];
  let targetOrg: Awaited<ReturnType<typeof takeGitHubInstallationContext>>;
  try {
    if (installations.length !== 1 || !isGitHubInstallationId(installationId)) {
      throw new BadRequestError("Missing or invalid installation_id parameter");
    }
    targetOrg = await takeGitHubInstallationContext(params, userId);
    if (!(await canManageGitHubInstallation(userId, installationId))) {
      throw new ForbiddenError("GitHub installation administrator required");
    }
    await bindGitHubInstallation(targetOrg.id, installationId);
  } catch (error) {
    return toErrorResponse(error, req);
  }

  const onboardingUrl = `/onboarding?step=3&orgId=${targetOrg.id}`;
  const settingsUrl = `/dashboard/${targetOrg.slug}/settings/github`;
  const successUrl = targetOrg.onboarding ? onboardingUrl : `${settingsUrl}?sync=success`;
  const errorUrl = targetOrg.onboarding ? onboardingUrl : `${settingsUrl}?sync=error`;
  try {
    const syncResult = await syncRepositories(installationId, targetOrg.id);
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
    return NextResponse.redirect(new URL(errorUrl, req.url));
  }

  // 6. Completion Redirect back to DevOrbit dashboard settings
  return NextResponse.redirect(new URL(successUrl, req.url));
}
