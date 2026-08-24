import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, orgs, userFeedback } from "@/db";
import { withAuth } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { feedbackSubmissionSchema } from "@/lib/validations/feedback";
import { sendFeedbackWebhookNotification } from "@/lib/feedback-webhook";

export const dynamic = "force-dynamic";

// 5 feedback submissions per user per hour
const FEEDBACK_RATE_LIMIT = { capacity: 5, refillRate: 5 / 3600, windowSeconds: 3600 };

/**
 * Parses "/dashboard/{orgSlug}(/repos/{repoName})?..." into org slug.
 */
function parseOrgSlugFromPath(path?: string | null): string | undefined {
  if (!path) return undefined;
  const clean = path.split("?")[0].split("#")[0];
  const match = clean.match(/^\/dashboard\/([^/]+)/);
  if (!match) return undefined;
  try {
    return match[1] ? decodeURIComponent(match[1]) : undefined;
  } catch {
    return match[1];
  }
}

/**
 * POST /api/feedback
 *
 * Receives in-app user feedback / bug reports, persists them to the user_feedback
 * database table, and notifies internal team channels via Slack/Discord webhooks (Task 124).
 *
 * Steps:
 * 1. Authenticate user session (withAuth).
 * 2. Validate payload schema with Zod (type, message max 1000 chars, page_url).
 * 3. Enforce rate limiting (5 submissions/user/hour).
 * 4. Resolve organization ID from payload or URL context if present.
 * 5. Insert feedback row into user_feedback table.
 * 6. Fire background webhook notification to Slack/Discord (non-blocking).
 * 7. Return 201 Created with saved feedback entity.
 */
export const POST = withAuth(async (req: NextRequest, { user }) => {
  // 1. Parse and validate JSON request body
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Bad Request: Malformed JSON payload in request body" },
      { status: 400 }
    );
  }

  const parseResult = feedbackSubmissionSchema.safeParse(rawBody);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Bad Request: Invalid feedback payload",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const data = parseResult.data;

  // 2. Strict Rate Limiting: 5 submissions per user per hour
  const limit = await checkRateLimit(`feedback_submission:${user.id}`, FEEDBACK_RATE_LIMIT);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: "Too many feedback submissions. Please try again later.",
        retryAfter: limit.retryAfter,
      },
      {
        status: 429,
        headers: { "Retry-After": String(Math.max(1, limit.retryAfter)) },
      }
    );
  }

  const pageUrl = data.page_url || data.pageUrl || null;
  let orgId = data.org_id || data.orgId || null;
  let resolvedOrgSlug: string | undefined = undefined;

  // 3. Best-effort org resolution from context if orgId is not provided
  const parsedSlug = parseOrgSlugFromPath(pageUrl);
  if (parsedSlug) {
    resolvedOrgSlug = parsedSlug;
    if (!orgId) {
      try {
        const [org] = await db
          .select({ id: orgs.id })
          .from(orgs)
          .where(eq(orgs.slug, parsedSlug))
          .limit(1);
        if (org) {
          orgId = org.id;
        }
      } catch (err) {
        console.warn("[Feedback API] Failed to resolve org from slug:", err);
      }
    }
  }

  try {
    // 4. Insert row into user_feedback table
    const [inserted] = await db
      .insert(userFeedback)
      .values({
        userId: user.id,
        orgId: orgId ?? null,
        type: data.type,
        message: data.message,
        pageUrl: pageUrl ?? null,
        status: "new",
      })
      .returning();

    // 5. Fire background webhook alert to Slack / Discord (non-blocking)
    sendFeedbackWebhookNotification({
      feedbackId: inserted?.id,
      userId: user.id,
      userEmail: user.email,
      userName: user.name || (user as { githubUsername?: string }).githubUsername,
      orgSlug: resolvedOrgSlug,
      type: data.type,
      message: data.message,
      pageUrl: pageUrl ?? null,
      createdAt: inserted?.createdAt ?? new Date(),
    }).catch((webhookErr) => {
      console.warn("[Feedback API] Background webhook notification failed:", webhookErr);
    });

    return NextResponse.json(
      {
        success: true,
        feedback: inserted,
      },
      { status: 201 }
    );
  } catch (dbError) {
    console.error("[Feedback API] Database insertion error:", dbError);
    return NextResponse.json(
      {
        error: "Failed to save feedback. Please try again later.",
      },
      { status: 500 }
    );
  }
});
