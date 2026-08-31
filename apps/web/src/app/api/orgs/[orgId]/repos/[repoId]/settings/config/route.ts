import type { NextRequest } from "next/server";
import { withRole } from "@/lib/api-middlewares";
import { POST as repoConfigPost } from "@/app/api/repos/[repoId]/settings/config/route";

export const dynamic = "force-dynamic";

/**
 * POST /api/orgs/[orgId]/repos/[repoId]/settings/config
 *
 * Org-scoped route alias for configuration PR creation.
 * Delegates directly to the primary repo-scoped route handler with Maintainer+ RBAC verification.
 */
export const POST = withRole("maintainer", async (req: NextRequest, { params }) => {
  const resolved = (await params) ?? {};
  return repoConfigPost(req, {
    params: Promise.resolve({ repoId: resolved.repoId }),
  });
});
