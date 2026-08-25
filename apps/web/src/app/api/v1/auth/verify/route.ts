import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db, orgs, orgMemberships } from "@/db";
import { requireUser, UnauthorizedError, createUnauthorizedResponse } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/auth/verify
 * CLI-facing token check: validates a Bearer PAT (or session) and returns
 * the authenticated user plus their organization memberships.
 * - 200 OK: { valid: true, user: { id, email, name }, orgs: [{ id, name, role }] }
 * - 401 Unauthorized: { error: "..." }
 */
export async function GET(req: NextRequest) {
  let user: { id: string; email: string; name: string };
  try {
    const session = await requireUser(req);
    user = {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
    };
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return createUnauthorizedResponse(error.message);
    }
    return createUnauthorizedResponse();
  }

  try {
    const memberships = await db
      .select({ id: orgs.id, name: orgs.name, role: orgMemberships.role })
      .from(orgMemberships)
      .innerJoin(orgs, eq(orgMemberships.orgId, orgs.id))
      .where(eq(orgMemberships.userId, user.id));

    return NextResponse.json({
      valid: true,
      user,
      orgs: memberships,
    });
  } catch (error) {
    console.error("[/api/v1/auth/verify]", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
