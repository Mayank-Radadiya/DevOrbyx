import { NextResponse, type NextRequest } from "next/server";
import { getOrgFootprint } from "@/lib/footprint";
import { withRole } from "@/lib/api-middlewares";

export const dynamic = "force-dynamic";

/**
 * GET /api/orgs/[orgId]/footprint
 *
 * Data footprint for the Data & Retention settings section (Task 149).
 * Maintainer+ (covers owner). Returns indexed repo count plus approximate
 * storage derived from embedding and agent event log row counts.
 * Zero-data orgs return all zeros (no division, no throw).
 */
export const GET = withRole("maintainer", async (_req: NextRequest, { orgId }) => {
  try {
    return NextResponse.json(await getOrgFootprint(orgId), { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to retrieve organization data footprint",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
