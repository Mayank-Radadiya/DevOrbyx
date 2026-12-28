import { NextResponse, type NextRequest } from "next/server";
import { createUnauthorizedResponse, getServerSession } from "@/lib/auth-utils";
import { BadRequestError, ForbiddenError, toErrorResponse } from "@/lib/exceptions";
import {
  canManageGitHubInstallation,
  isGitHubInstallationId,
} from "@/lib/github/installation-authority";
import { bindGitHubInstallation } from "@/lib/github/installation-binding";
import { takeGitHubInstallationContext } from "@/lib/github/installation-context";
import { consumeGitHubInstallState, readGitHubInstallState } from "@/lib/github/installation-state";
import { provisionGitHubMarketplaceOrg } from "@/lib/github/marketplace-provisioning";
import { checkRateLimit, createRateLimitResponse } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** Links a confirmed DevOrbit install intent or sends Marketplace users to confirmation. */
export async function GET(req: NextRequest): Promise<Response> {
  const url = new URL(req.url);
  const params = url.searchParams;
  const session = await getServerSession(req);
  if (!session?.user?.id) {
    const signInUrl = new URL("/sign-in", req.url);
    signInUrl.searchParams.set("callbackUrl", url.pathname + url.search);
    return NextResponse.redirect(signInUrl);
  }

  const limit = await checkRateLimit(`github-install:${session.user.id}`, "sensitive");
  if (!limit.allowed) return createRateLimitResponse(limit);

  const installations = params.getAll("installation_id");
  const installationId = installations[0];
  if (installations.length === 0) {
    try {
      const org = await takeGitHubInstallationContext(params, session.user.id);
      return NextResponse.redirect(
        new URL(`/dashboard/${org.slug}/settings?error=installation_cancelled`, req.url)
      );
    } catch {
      return NextResponse.redirect(new URL("/dashboard?error=installation_cancelled", req.url));
    }
  }

  try {
    if (installations.length !== 1 || !isGitHubInstallationId(installationId)) {
      throw new BadRequestError("Invalid GitHub installation identifier");
    }

    if (!params.has("state")) {
      const confirmationUrl = new URL("/dashboard/github/install", req.url);
      confirmationUrl.searchParams.set("installation_id", installationId);
      return NextResponse.redirect(confirmationUrl);
    }

    const org = await takeGitHubInstallationContext(params, session.user.id);
    if (!(await canManageGitHubInstallation(session.user.id, installationId))) {
      throw new ForbiddenError("GitHub installation administrator required");
    }

    await bindGitHubInstallation(org.id, installationId);
    const nextPath = org.onboarding
      ? `/onboarding?step=3&orgId=${org.id}`
      : `/dashboard/${org.slug}/repos/connect?tab=available`;
    return NextResponse.redirect(new URL(nextPath, req.url));
  } catch (error) {
    return toErrorResponse(error, req);
  }
}

/** Provisions a Marketplace organization after the installing user explicitly confirms. */
export async function POST(req: NextRequest): Promise<Response> {
  const session = await getServerSession(req);
  if (!session?.user?.id) return createUnauthorizedResponse();

  const limit = await checkRateLimit(`github-install:${session.user.id}`, "sensitive");
  if (!limit.allowed) return createRateLimitResponse(limit);

  try {
    const form = await req.formData().catch(() => null);
    const state = await readGitHubInstallState(form?.get("state"), session.user.id);
    if (state.action !== "provision" || !isGitHubInstallationId(state.installationId)) {
      throw new ForbiddenError("Marketplace confirmation is required to create an organization.");
    }
    await consumeGitHubInstallState(state.nonce);
    if (!(await canManageGitHubInstallation(session.user.id, state.installationId))) {
      throw new ForbiddenError("GitHub installation administrator required");
    }

    const org = await provisionGitHubMarketplaceOrg(
      session.user,
      state.orgId,
      state.installationId
    );
    return NextResponse.redirect(new URL(`/dashboard/${org.slug}/welcome`, req.url), 303);
  } catch (error) {
    return toErrorResponse(error, req);
  }
}
