import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, prNegotiationQueue, pullRequests, repos } from "@/db";
import { isBotAuthor } from "@/lib/github/bots";

const commentSchema = z.object({
  id: z.union([z.number(), z.string()]),
  body: z.string().max(20000).optional().nullable(),
  user: z.object({ login: z.string() }).passthrough().optional().nullable(),
  html_url: z.string().optional().nullable(),
});

const baseSchema = z.object({
  action: z.string(),
  repository: z.object({ id: z.union([z.number(), z.string()]) }).passthrough(),
});

/** pull_request_review_comment: inline review feedback on a PR diff. */
const reviewCommentSchema = baseSchema.extend({
  comment: commentSchema,
  pull_request: z.object({ number: z.number() }).passthrough(),
});

/** issue_comment: only PR-scoped comments (issue carries a pull_request key). */
const issueCommentSchema = baseSchema.extend({
  comment: commentSchema,
  issue: z.object({ number: z.number(), pull_request: z.unknown().optional() }).passthrough(),
});

export interface PrCommentResult {
  status: "queued" | "ignored" | "error";
  reason?: string;
  repoId?: string;
  prNumber?: number;
  queueId?: string;
}

async function enqueuePrComment(args: {
  githubRepoId: string;
  prNumber: number;
  commentId: string;
  body: string;
  author: string;
  url: string | null;
}): Promise<PrCommentResult> {
  const [repo] = await db
    .select({
      id: repos.id,
      orgId: repos.orgId,
      fullName: repos.fullName,
      isActive: repos.isActive,
    })
    .from(repos)
    .where(eq(repos.githubRepoId, args.githubRepoId))
    .limit(1);

  if (!repo) {
    return { status: "ignored", reason: `Repository ${args.githubRepoId} not connected` };
  }
  if (!repo.isActive) {
    return { status: "ignored", reason: `Repository ${repo.fullName} inactive`, repoId: repo.id };
  }

  // Task 170: only DevOrbit-created PRs enter negotiation (is_ai_assisted flag).
  const [pr] = await db
    .select({
      id: pullRequests.id,
      runId: pullRequests.runId,
      isAiAssisted: pullRequests.isAiAssisted,
    })
    .from(pullRequests)
    .where(and(eq(pullRequests.repoId, repo.id), eq(pullRequests.prNumber, args.prNumber)))
    .limit(1);

  if (!pr || !pr.isAiAssisted) {
    return {
      status: "ignored",
      reason: `PR #${args.prNumber} is not DevOrbit-created`,
      repoId: repo.id,
      prNumber: args.prNumber,
    };
  }

  // Idempotent enqueue — redelivered webhooks hit the unique comment id.
  const [row] = await db
    .insert(prNegotiationQueue)
    .values({
      orgId: repo.orgId,
      repoId: repo.id,
      prNumber: args.prNumber,
      commentGithubId: args.commentId,
      commentBody: args.body,
      commentAuthor: args.author,
      commentUrl: args.url,
      status: "queued",
      runId: pr.runId,
    })
    .onConflictDoNothing({ target: prNegotiationQueue.commentGithubId })
    .returning({ id: prNegotiationQueue.id });

  return {
    status: "queued",
    repoId: repo.id,
    prNumber: args.prNumber,
    queueId: row?.id,
    reason: row ? undefined : "duplicate delivery",
  };
}

/**
 * Task 170 — `pull_request_review_comment` handler. Queues inline review
 * feedback on DevOrbit PRs for AI negotiation processing.
 */
export async function handlePullRequestReviewCommentEvent(
  payload: unknown
): Promise<PrCommentResult> {
  const parsed = reviewCommentSchema.safeParse(payload);
  if (!parsed.success || parsed.data.action !== "created") {
    return { status: "ignored", reason: "unsupported action or malformed payload" };
  }
  const { comment, pull_request, repository } = parsed.data;
  const body = (comment.body ?? "").trim();
  if (!body) return { status: "ignored", reason: "empty comment body" };
  if (isBotAuthor(comment.user?.login ?? null)) {
    return { status: "ignored", reason: "bot-authored comment" };
  }
  try {
    return await enqueuePrComment({
      githubRepoId: String(repository.id),
      prNumber: pull_request.number,
      commentId: String(comment.id),
      body,
      author: comment.user?.login ?? "unknown",
      url: comment.html_url ?? null,
    });
  } catch (error) {
    console.error("[PR Negotiation] enqueue failed:", error);
    return { status: "error", reason: "database error during enqueue" };
  }
}

/**
 * Task 170 — `issue_comment` handler. Only PR-scoped comments (issue has a
 * `pull_request` key); pure issue chatter stays on the triage path.
 */
export async function handleIssueCommentEvent(payload: unknown): Promise<PrCommentResult> {
  const parsed = issueCommentSchema.safeParse(payload);
  if (!parsed.success || parsed.data.action !== "created") {
    return { status: "ignored", reason: "unsupported action or malformed payload" };
  }
  // No pull_request key → plain issue comment, not PR negotiation.
  if (!parsed.data.issue.pull_request) {
    return { status: "ignored", reason: "issue comment is not on a pull request" };
  }
  const { comment, issue, repository } = parsed.data;
  const body = (comment.body ?? "").trim();
  if (!body) return { status: "ignored", reason: "empty comment body" };
  if (isBotAuthor(comment.user?.login ?? null)) {
    return { status: "ignored", reason: "bot-authored comment" };
  }
  try {
    return await enqueuePrComment({
      githubRepoId: String(repository.id),
      prNumber: issue.number,
      commentId: String(comment.id),
      body,
      author: comment.user?.login ?? "unknown",
      url: comment.html_url ?? null,
    });
  } catch (error) {
    console.error("[PR Negotiation] enqueue failed:", error);
    return { status: "error", reason: "database error during enqueue" };
  }
}
