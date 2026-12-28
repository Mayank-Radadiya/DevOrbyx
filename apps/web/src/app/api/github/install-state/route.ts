import { NextResponse, type NextRequest } from "next/server";
import { getServerSession, createUnauthorizedResponse } from "@/lib/auth-utils";
import { BadRequestError, ForbiddenError, toErrorResponse } from "@/lib/exceptions";
import { isGitHubInstallationOwner } from "@/lib/github/installation-context";
import { issueGitHubInstallState } from "@/lib/github/installation-state";
import { isValidUuid } from "@/lib/rbac";

export const dynamic = "force-dynamic";

/** Starts a GitHub App installation from the explicitly selected DevOrbit organization. */
export async function GET(req: NextRequest): Promise<Response> {
  const session = await getServerSession(req);
  if (!session?.user?.id) return createUnauthorizedResponse();

  const params = req.nextUrl.searchParams;
  const orgIds = params.getAll("orgId");
  const orgId = orgIds[0];
  try {
    if (orgIds.length !== 1 || !isValidUuid(orgId)) {
      throw new BadRequestError("A single organization ID is required to start GitHub setup");
    }
    if (!(await isGitHubInstallationOwner(session.user.id, orgId))) {
      throw new ForbiddenError(
        "Organization owner role required to configure GitHub App installation"
      );
    }

    const appSlug = process.env.NEXT_PUBLIC_GITHUB_APP_SLUG?.trim() || "devorbit-ai";
    if (!/^[a-z0-9-]+$/i.test(appSlug)) {
      throw new BadRequestError("Invalid GitHub App configuration");
    }
    const state = await issueGitHubInstallState({
      userId: session.user.id,
      orgId,
      action: params.get("onboarding") === "1" ? "onboarding" : "link",
    });
    const installUrl = new URL(`https://github.com/apps/${appSlug}/installations/new`);
    installUrl.searchParams.set("state", state);
    return NextResponse.redirect(installUrl, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toErrorResponse(error, req);
  }
}
