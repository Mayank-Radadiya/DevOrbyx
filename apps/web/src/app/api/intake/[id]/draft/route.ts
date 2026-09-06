import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { readDb, intakeRecords, orgMemberships } from "@/db";
import { getServerSession } from "@/lib/auth-utils";
import { verifyInternalApiSecret } from "@/lib/internal-auth";
import { createDraftIssueFromIntake } from "@/lib/intake/draft-issue";
import { isValidUuid } from "@/lib/rbac";

export const dynamic = "force-dynamic";

/**
 * POST /api/intake/[id]/draft
 *
 * Creates a draft GitHub issue via Octokit from a pending intake record,
 * tags it with `devorbit-intake`, and notifies the originating user.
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
    return NextResponse.json(
      { error: `Intake record not found: "${intakeRecordId}"` },
      { status: 404 }
    );
  }

  // If user session, ensure user is originating user or member of the org
  if (session?.user) {
    const isOriginator = session.user.id === record.userId;
    if (!isOriginator) {
      const [membership] = await readDb
        .select()
        .from(orgMemberships)
        .where(
          and(eq(orgMemberships.orgId, record.orgId), eq(orgMemberships.userId, session.user.id))
        )
        .limit(1);

      if (!membership) {
        return NextResponse.json(
          { error: "Forbidden: Access denied to this organization's intake records" },
          { status: 403 }
        );
      }
    }
  }

  // 3. Parse optional body parameters
  let body: Record<string, any> = {};
  try {
    const text = await req.text();
    if (text.trim()) {
      body = JSON.parse(text);
    }
  } catch {
    return NextResponse.json({ error: "Malformed JSON payload" }, { status: 400 });
  }

  try {
    const result = await createDraftIssueFromIntake({
      intakeRecordId,
      repoId: body.repoId,
      customTitle: body.title,
      customDescription: body.description,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || "Failed to create draft GitHub issue" },
      { status: 400 }
    );
  }
}
