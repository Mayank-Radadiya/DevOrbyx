import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { verifyInternalApiSecret } from "@/lib/internal-auth";
import { createDraftIssueFromIntake } from "@/lib/intake/draft-issue";

export const dynamic = "force-dynamic";

const draftSchema = z.object({
  intakeRecordId: z.string().uuid("intakeRecordId must be a valid UUID"),
  repoId: z.string().uuid("repoId must be a valid UUID").optional(),
  title: z.string().optional(),
  description: z.string().optional(),
});

/**
 * POST /api/internal/intake/draft
 *
 * Internal endpoint for trusted workers/services to create an auto-draft GitHub issue.
 * Authenticated via X-Internal-Secret.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!verifyInternalApiSecret(req)) {
    return NextResponse.json(
      { error: "Unauthorized: Missing or invalid X-Internal-Secret header" },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Malformed JSON payload" }, { status: 400 });
  }

  const parseResult = draftSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      { error: "Invalid payload structure", details: parseResult.error.format() },
      { status: 400 }
    );
  }

  try {
    const result = await createDraftIssueFromIntake({
      intakeRecordId: parseResult.data.intakeRecordId,
      repoId: parseResult.data.repoId,
      customTitle: parseResult.data.title,
      customDescription: parseResult.data.description,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || "Failed to create draft issue" },
      { status: 400 }
    );
  }
}
