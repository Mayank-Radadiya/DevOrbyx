import { NextResponse, type NextRequest } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { readDb, intakeRecords, orgMemberships, orgs } from "@/db";
import { getServerSession } from "@/lib/auth-utils";
import { verifyInternalApiSecret } from "@/lib/internal-auth";
import { confirmDraftIssue } from "@/lib/intake/draft-issue";
import { hasRequiredRole, isValidUuid } from "@/lib/rbac";

export const dynamic = "force-dynamic";

/**
 * POST /api/intake/[id]/confirm
 *
 * Confirms a draft GitHub issue, marks intake record as 'confirmed',
 * removes the `devorbit-intake` label, and triggers the AI issue triage pipeline (Task 64).
 */
export async function POST(
  req: NextRequest,
  props: { params: Promise<{ id: string }> | { id: string } }
): Promise<NextResponse> {
  const resolvedParams = await Promise.resolve(props.params);
  const intakeRecordId = resolvedParams?.id;

  if (!intakeRecordId || !isValidUuid(intakeRecordId)) {
    return NextResponse.json({ error: "Invalid intake record ID format" }, { status: 400 });
  }

  // 1. Authenticate via internal secret OR user session
  const isInternal = verifyInternalApiSecret(req);
  let session = null;
  if (!isInternal) {
    session = await getServerSession(req);
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized: Authentication required" }, { status: 401 });
    }
  }

  // 2. Lookup intake record to verify tenant/user authorization
  const [record] = await readDb
    .select({
      id: intakeRecords.id,
      orgId: intakeRecords.orgId,
      userId: intakeRecords.userId,
      status: intakeRecords.status,
    })
    .from(intakeRecords)
    .where(eq(intakeRecords.id, intakeRecordId))
    .limit(1);

  if (!record) {
    return NextResponse.json({ error: "Intake record not found" }, { status: 404 });
  }

  // Intake actions write to GitHub and require current contributor access.
  if (session?.user) {
    const [membership] = await readDb
      .select({ role: orgMemberships.role })
      .from(orgMemberships)
      .innerJoin(orgs, eq(orgs.id, orgMemberships.orgId))
      .where(
        and(
          eq(orgMemberships.orgId, record.orgId),
          eq(orgMemberships.userId, session.user.id),
          isNull(orgs.deletedAt)
        )
      )
      .limit(1);

    if (!membership) {
      return NextResponse.json({ error: "Intake record not found" }, { status: 404 });
    }

    if (!hasRequiredRole(membership.role, "contributor")) {
      return NextResponse.json(
        { error: "Forbidden: Contributor access to this organization is required" },
        { status: 403 }
      );
    }
  }

  try {
    const result = await confirmDraftIssue({
      intakeRecordId,
      userId: session?.user?.id,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to confirm draft issue" },
      { status: 400 }
    );
  }
}
