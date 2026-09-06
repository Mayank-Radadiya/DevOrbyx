import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { verifyInternalApiSecret } from "@/lib/internal-auth";
import { confirmDraftIssue } from "@/lib/intake/draft-issue";

export const dynamic = "force-dynamic";

const confirmSchema = z.object({
  intakeRecordId: z.string().uuid("intakeRecordId must be a valid UUID").optional(),
  repoId: z.string().uuid("repoId must be a valid UUID").optional(),
  githubIssueNumber: z.number().int().positive().optional(),
});

/**
 * POST /api/internal/intake/confirm
 *
 * Internal endpoint for trusted workers/services to confirm a draft issue
 * and seamlessly hand off to AI triage.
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

  const parseResult = confirmSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      { error: "Invalid payload structure", details: parseResult.error.format() },
      { status: 400 }
    );
  }

  try {
    const result = await confirmDraftIssue({
      intakeRecordId: parseResult.data.intakeRecordId,
      repoId: parseResult.data.repoId,
      githubIssueNumber: parseResult.data.githubIssueNumber,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || "Failed to confirm draft issue" },
      { status: 400 }
    );
  }
}
