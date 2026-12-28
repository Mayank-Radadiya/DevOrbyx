import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { and, eq, isNull } from "drizzle-orm";
import { readDb, intakeRecords, orgMemberships, orgs } from "@/db";
import { getServerSession } from "@/lib/auth-utils";
import { verifyInternalApiSecret } from "@/lib/internal-auth";
import { createDraftIssueFromIntake } from "@/lib/intake/draft-issue";
import { hasRequiredRole, isValidUuid } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const draftSchema = z.object({
  repoId: z.string().uuid().optional(),
  title: z.string().optional(),
  description: z.string().optional(),
});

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

  // 3. Parse optional body parameters
  let body: unknown = {};
  try {
    const text = await req.text();
    if (text.trim()) {
      body = JSON.parse(text);
    }
  } catch {
    return NextResponse.json({ error: "Malformed JSON payload" }, { status: 400 });
  }

  const parsed = draftSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid draft payload" }, { status: 400 });
  }

  try {
    const result = await createDraftIssueFromIntake({
      intakeRecordId,
      repoId: parsed.data.repoId,
      customTitle: parsed.data.title,
      customDescription: parsed.data.description,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to create draft GitHub issue" },
      { status: 400 }
    );
  }
}
