import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getInstallationOctokit } from "@/lib/github";
import {
  appendAiFooter,
  verifyInternalApiSecret,
  mapToGitHubReviewEvent,
  AI_FOOTER,
} from "@/lib/internal-auth";
import { logAiAction, mapApprovalStatusToActionStatus } from "@/lib/ai-actions";
import {
  logGuardrailViolations,
  type LogGuardrailViolationInput,
} from "@/lib/security/guardrail-logger";
import { dispatchWebhookEvent } from "@/lib/webhooks/dispatch";
import { db, guardrails, repos } from "@/db";
import { and, eq, isNull, or } from "drizzle-orm";

export const dynamic = "force-dynamic";

const inlineCommentSchema = z.object({
  path: z.string().optional(),
  file_path: z.string().optional(),
  line: z.number().int().positive().optional(),
  line_number: z.number().int().positive().optional(),
  body: z.string().optional(),
  comment: z.string().optional(),
});

const guardrailViolationPublishSchema = z.object({
  rule: z.string().optional(),
  name: z.string().optional(),
  explanation: z.string().optional(),
  message: z.string().optional(),
  file_path: z.string().optional(),
  filePath: z.string().optional(),
  path: z.string().optional(),
  line_number: z.number().int().positive().optional(),
  line: z.number().int().positive().optional(),
  severity: z.string().optional(),
  guardrail_id: z.string().uuid().optional(),
  guardrailId: z.string().uuid().optional(),
});

const prReviewPublishSchema = z.object({
  installation_id: z.union([z.number(), z.string()]).transform((val) => {
    const num = typeof val === "string" ? parseInt(val, 10) : val;
    if (Number.isNaN(num) || num <= 0) {
      throw new Error("installation_id must be a positive integer");
    }
    return num;
  }),
  repo_full_name: z
    .string()
    .min(3)
    .refine((val) => val.includes("/"), {
      message: "repo_full_name must be in 'owner/repo' format",
    }),
  pr_number: z.number().int().positive(),
  commit_sha: z.string().min(4),
  summary: z.string().min(1),
  inline_comments: z.array(inlineCommentSchema).optional().default([]),
  guardrail_violations: z.array(guardrailViolationPublishSchema).optional().default([]),
  approval_status: z.string().optional().default("COMMENT"),
});

/**
 * POST /api/internal/github/pulls/review
 *
 * Internal API to publish AI pull request reviews and inline comments back to GitHub.
 *
 * Features & Edge Cases:
 * 1. Authenticates via X-Internal-Secret header.
 * 2. Uses Octokit installation client factory.
 * 3. Maps approval_status to GitHub review events (APPROVE, REQUEST_CHANGES, COMMENT).
 * 4. Appends standard AI transparency footer.
 * 5. Idempotently skips duplicate reviews on identical commit SHA.
 * 6. "Line Not In Diff" Fallback: If GitHub rejects inline comments with HTTP 422 Unprocessable Entity,
 *    gracefully formats the comments into bullet points in the main review body and retries submission.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  // 1. Authenticate internal request
  if (!verifyInternalApiSecret(req)) {
    return NextResponse.json(
      { error: "Unauthorized: Missing or invalid X-Internal-Secret header" },
      { status: 401 }
    );
  }

  // 2. Parse and validate JSON payload
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Bad Request: Malformed JSON payload in request body" },
      { status: 400 }
    );
  }

  const parseResult = prReviewPublishSchema.safeParse(rawBody);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Bad Request: Invalid payload structure",
        details: parseResult.error.format(),
      },
      { status: 400 }
    );
  }

  const {
    installation_id,
    repo_full_name,
    pr_number,
    commit_sha,
    summary,
    inline_comments,
    guardrail_violations,
    approval_status,
  } = parseResult.data;

  const [owner, repo] = repo_full_name.split("/");
  if (!owner || !repo) {
    return NextResponse.json(
      { error: "Bad Request: Invalid repo_full_name format" },
      { status: 400 }
    );
  }

  try {
    // 3. Acquire authenticated Octokit instance for the target installation
    const octokit = getInstallationOctokit(installation_id);

    // 4. Map approval verdict and format review body with AI footer
    const reviewEvent = mapToGitHubReviewEvent(approval_status);
    const reviewBody = appendAiFooter(summary);

    // 5. Normalize inline comments
    const normalizedComments = inline_comments
      .map((c) => ({
        path: (c.path || c.file_path || "").trim(),
        line: Number(c.line ?? c.line_number ?? 1),
        body: (c.body || c.comment || "").trim(),
      }))
      .filter((c) => c.path.length > 0 && c.line > 0 && c.body.length > 0);

    // 6. Idempotency Check: Prevent duplicate reviews on same commit SHA
    try {
      const { data: existingReviews } = await octokit.rest.pulls.listReviews({
        owner,
        repo,
        pull_number: pr_number,
        per_page: 50,
      });

      const alreadyReviewed = existingReviews.find(
        (r) =>
          r.commit_id === commit_sha &&
          (r.body?.includes(AI_FOOTER) ||
            r.body?.includes("Generated by DevOrbit Project Brain") ||
            r.body?.trim() === reviewBody.trim())
      );

      if (alreadyReviewed) {
        console.log(
          `[PR Review API] Idempotency: Review already posted on ${repo_full_name}#${pr_number} for commit ${commit_sha} (reviewId: ${alreadyReviewed.id})`
        );
        return NextResponse.json(
          {
            success: true,
            review_id: alreadyReviewed.id,
            event: reviewEvent,
            fallback_used: false,
            idempotent_skipped: true,
          },
          { status: 200 }
        );
      }
    } catch (listErr) {
      console.warn(
        `[PR Review API] Could not list existing reviews for ${repo_full_name}#${pr_number}; proceeding to create:`,
        listErr
      );
    }

    // 6b. Guardrail Violation Logging: Record violations immediately before posting review/comment to GitHub
    if (guardrail_violations && guardrail_violations.length > 0) {
      try {
        const [repoRecord] = await db
          .select({ orgId: repos.orgId, id: repos.id })
          .from(repos)
          .where(eq(repos.fullName, repo_full_name))
          .limit(1);

        if (repoRecord) {
          const activeGuardrails = await db
            .select({ id: guardrails.id, name: guardrails.name, severity: guardrails.severity })
            .from(guardrails)
            .where(
              and(
                eq(guardrails.orgId, repoRecord.orgId),
                or(isNull(guardrails.repoId), eq(guardrails.repoId, repoRecord.id))
              )
            );

          const violationInputs: LogGuardrailViolationInput[] = [];
          for (const v of guardrail_violations) {
            const matchedGuardrail =
              v.guardrail_id || v.guardrailId
                ? activeGuardrails.find((g) => g.id === (v.guardrail_id || v.guardrailId))
                : activeGuardrails.find(
                    (g) => g.name.toLowerCase() === (v.rule || v.name || "").toLowerCase()
                  ) || activeGuardrails[0];

            if (matchedGuardrail) {
              violationInputs.push({
                orgId: repoRecord.orgId,
                repoId: repoRecord.id,
                guardrailId: matchedGuardrail.id,
                pullRequestNumber: pr_number,
                filePath: (v.file_path || v.filePath || v.path || "unknown").trim(),
                severity: v.severity || matchedGuardrail.severity,
                message: (
                  v.explanation ||
                  v.message ||
                  v.rule ||
                  "Guardrail violation detected"
                ).trim(),
                metadata: {
                  rule: v.rule || matchedGuardrail.name,
                  line: v.line || v.line_number || null,
                  commitSha: commit_sha,
                },
              });
            }
          }

          if (violationInputs.length > 0) {
            await logGuardrailViolations(violationInputs);
          }
        }
      } catch (logErr) {
        console.warn("[PR Review API] Non-blocking guardrail violation logging error:", logErr);
      }
    }

    // 7. Submit Review with Strict Diff Fallback Strategy
    let reviewResult;
    let fallbackUsed = false;

    if (normalizedComments.length > 0) {
      try {
        reviewResult = await octokit.rest.pulls.createReview({
          owner,
          repo,
          pull_number: pr_number,
          commit_id: commit_sha,
          event: reviewEvent,
          body: reviewBody,
          comments: normalizedComments,
        });
        console.log(
          `[PR Review API] Created review with ${normalizedComments.length} inline comments on ${repo_full_name}#${pr_number} (reviewId: ${reviewResult.data.id})`
        );
      } catch (error: unknown) {
        const err = error as { status?: number; message?: string };
        const is422 =
          err.status === 422 ||
          err.message?.includes("422") ||
          err.message?.toLowerCase().includes("unprocessable");

        if (is422) {
          console.warn(
            `[PR Review API] Received 422 Unprocessable Entity from GitHub on PR #${pr_number}. ` +
              `Falling back: embedding ${normalizedComments.length} inline comments into main review body.`
          );

          fallbackUsed = true;
          const formattedComments = normalizedComments
            .map((c) => `- **\`${c.path}:${c.line}\`**: ${c.body}`)
            .join("\n\n");

          const fallbackBody = `${reviewBody}\n\n### 📝 Inline Findings (Fallback)\n\n${formattedComments}`;

          reviewResult = await octokit.rest.pulls.createReview({
            owner,
            repo,
            pull_number: pr_number,
            commit_id: commit_sha,
            event: reviewEvent,
            body: fallbackBody,
            comments: [],
          });

          console.log(
            `[PR Review API] Created fallback review on ${repo_full_name}#${pr_number} (reviewId: ${reviewResult.data.id})`
          );
        } else {
          throw error;
        }
      }
    } else {
      reviewResult = await octokit.rest.pulls.createReview({
        owner,
        repo,
        pull_number: pr_number,
        commit_id: commit_sha,
        event: reviewEvent,
        body: reviewBody,
      });
      console.log(
        `[PR Review API] Created general review on ${repo_full_name}#${pr_number} (reviewId: ${reviewResult.data.id})`
      );
    }

    // 8. Append to the AI action history ledger (telemetry only, never blocks the response)
    await logAiAction({
      repoFullName: repo_full_name,
      actionType: "pr_review",
      githubNumber: pr_number,
      githubUrl: `https://github.com/${repo_full_name}/pull/${pr_number}`,
      summary,
      status: mapApprovalStatusToActionStatus(approval_status),
    });

    // 9. Fan out to subscribed outbound webhooks (silently in the background, never blocks)
    try {
      const [repoRecord] = await db
        .select({ orgId: repos.orgId })
        .from(repos)
        .where(eq(repos.fullName, repo_full_name))
        .limit(1);

      if (repoRecord) {
        void dispatchWebhookEvent({
          orgId: repoRecord.orgId,
          eventType: "pr_review.completed",
          payload: {
            repository: repo_full_name,
            pullRequestNumber: pr_number,
            commitSha: commit_sha,
            approvalStatus: approval_status,
            reviewId: reviewResult?.data?.id ?? null,
            fallbackUsed,
            inlineCommentsCount: normalizedComments.length,
            summary: summary.length > 2000 ? `${summary.slice(0, 2000)}... [TRUNCATED]` : summary,
          },
        }).catch((whErr) =>
          console.warn("[PR Review API] Non-blocking webhook dispatch error:", whErr)
        );
      }
    } catch (whErr) {
      console.warn("[PR Review API] Non-blocking webhook dispatch setup error:", whErr);
    }

    return NextResponse.json(
      {
        success: true,
        review_id: reviewResult?.data?.id ?? null,
        event: reviewEvent,
        fallback_used: fallbackUsed,
        inline_comments_count: normalizedComments.length,
        idempotent_skipped: false,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    const err = error as { status?: number; message?: string };
    console.error(
      `[PR Review API Error] Failed to publish review to ${repo_full_name}#${pr_number}:`,
      error
    );
    return NextResponse.json(
      {
        error: "Internal Server Error: Failed to publish GitHub PR review",
        message: err.message || String(error),
      },
      { status: err.status && err.status >= 400 && err.status < 600 ? err.status : 500 }
    );
  }
}
