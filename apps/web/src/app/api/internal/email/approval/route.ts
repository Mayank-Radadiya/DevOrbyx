import { NextResponse, type NextRequest } from "next/server";
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, orgMemberships, repos, runs, users } from "@/db";
import { verifyInternalApiSecret } from "@/lib/internal-auth";
import { generateMagicLinkToken } from "@/lib/auth/magic-links";
import { sendApprovalMagicLinkEmail } from "@/lib/email";

export const dynamic = "force-dynamic";

const approvalEmailDispatchSchema = z.object({
  orgId: z.string().uuid("orgId must be a valid UUID"),
  runId: z.string().uuid("runId must be a valid UUID"),
  title: z.string().min(1).default("AI run"),
  planSummary: z.string().optional().default(""),
  estimatedCost: z.union([z.number(), z.string()]).optional().default(0.05),
  estimatedFiles: z.number().int().nonnegative().optional().default(0),
  estimatedLines: z.number().int().nonnegative().optional().default(0),
});

/**
 * POST /api/internal/email/approval
 *
 * Trusted internal endpoint (X-Internal-Secret gated) invoked by Temporal
 * RunWorkflow when a run transitions to `awaiting_approval`.
 *
 * Compiles the plan summary, estimated cost, generates cryptographically signed,
 * single-use, 24-hour expiring magic links for approval and rejection, and dispatches
 * transactional emails via Resend to all Owners and Maintainers of the repository organization.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  // 1. Authenticate internal worker request
  if (!process.env.INTERNAL_API_SECRET?.trim() || !verifyInternalApiSecret(req)) {
    return NextResponse.json(
      { error: "Unauthorized: Missing or invalid X-Internal-Secret header" },
      { status: 401 }
    );
  }

  // 2. Parse and validate JSON payload
  const body = await req.json().catch(() => null);
  const parsed = approvalEmailDispatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const { orgId, runId, title, planSummary, estimatedCost, estimatedFiles, estimatedLines } =
    parsed.data;

  try {
    // Bind the worker's recipient organization to the run before handling plan details.
    const [run] = await db
      .select({ id: runs.id })
      .from(runs)
      .innerJoin(repos, eq(runs.repoId, repos.id))
      .where(and(eq(runs.id, runId), eq(repos.orgId, orgId)))
      .limit(1);

    if (!run) {
      return NextResponse.json({ error: "Run not found in this organization" }, { status: 404 });
    }

    // 3. Resolve all Owners and Maintainers with configured email addresses
    const maintainers = await db
      .select({
        id: users.id,
        email: users.email,
        githubUsername: users.githubUsername,
        role: orgMemberships.role,
      })
      .from(orgMemberships)
      .innerJoin(users, eq(orgMemberships.userId, users.id))
      .where(
        and(
          eq(orgMemberships.orgId, orgId),
          inArray(orgMemberships.role, ["owner", "maintainer"]),
          isNotNull(users.email),
          isNull(users.deletedAt)
        )
      );

    if (!maintainers || maintainers.length === 0) {
      console.warn(
        `[Approval Email Dispatch] No maintainers/owners with email found for org ${orgId}. Skipping.`
      );
      return NextResponse.json(
        { success: true, status: "skipped", reason: "no_maintainers_with_email" },
        { status: 200 }
      );
    }

    const baseUrl = (
      process.env.NEXT_PUBLIC_APP_URL ||
      process.env.BETTER_AUTH_URL ||
      (process.env.NODE_ENV === "production" ? "https://app.devorbit.io" : "http://localhost:3000")
    ).replace(/\/$/, "");

    // 4. Generate signed magic-link tokens and dispatch emails
    const dispatched: string[] = [];
    for (const member of maintainers) {
      if (!member.email) continue;

      const approveToken = await generateMagicLinkToken({
        runId,
        orgId,
        userId: member.id,
        action: "approve",
      });

      const rejectToken = await generateMagicLinkToken({
        runId,
        orgId,
        userId: member.id,
        action: "reject",
      });

      const approveUrl = `${baseUrl}/approve/${encodeURIComponent(approveToken)}`;
      const rejectUrl = `${baseUrl}/reject/${encodeURIComponent(rejectToken)}`;

      const emailResult = await sendApprovalMagicLinkEmail({
        email: member.email,
        recipientName: member.githubUsername,
        runId,
        runTitle: title,
        planSummary,
        estimatedCost,
        estimatedFiles,
        estimatedLines,
        approveUrl,
        rejectUrl,
      });

      if (emailResult.success) {
        dispatched.push(member.email);
      } else {
        console.warn(
          `[Approval Email Dispatch] Failed to send email to ${member.email}:`,
          emailResult.error
        );
      }
    }

    return NextResponse.json(
      {
        success: true,
        status: "sent",
        recipientCount: dispatched.length,
        recipients: dispatched,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    const err = error as { message?: string };
    console.error("[Approval Email Dispatch] Unexpected failure:", error);
    return NextResponse.json(
      { error: "Failed to dispatch approval emails", details: err?.message || String(error) },
      { status: 500 }
    );
  }
}
