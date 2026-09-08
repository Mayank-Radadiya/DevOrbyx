import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, issues, orgMemberships, repos, runs, users } from "@/db";
import { hasRequiredRole } from "@/lib/rbac";
import { signalRunWorkflow } from "@/lib/temporal";
import { logAuditAction } from "@/lib/audit-logger";
import { isBotAuthor } from "@/lib/github/bots";

const commandPayloadSchema = z.object({
  action: z.string(),
  comment: z.object({
    body: z.string().max(20000).optional().nullable(),
    user: z.object({ login: z.string() }).passthrough().optional().nullable(),
  }),
  issue: z.object({ number: z.number(), pull_request: z.unknown().optional() }).passthrough(),
  repository: z.object({ id: z.union([z.number(), z.string()]) }).passthrough(),
});

export interface DevorbitCommand {
  action: "approve" | "reject";
  reason: string | null;
}

export interface DevorbitCommandResult {
  handled: boolean;
  status?: "approved" | "rejected" | "denied";
  reason?: string;
  runId?: string;
}

// Own-line match only — a mention inside prose ("try /devorbit approve sometime")
// must not fire. Reason is double-quoted per Task 173 spec.
const COMMAND_RE = /^\s*\/devorbit\s+(approve|reject)(?:\s+--reason\s+"([^"]{1,500})")?\s*$/m;

/**
 * Task 173 — pure parser for `/devorbit approve` /
 * `/devorbit reject --reason "..."` GitHub comment commands.
 */
export function parseDevorbitCommand(body: string): DevorbitCommand | null {
  const m = COMMAND_RE.exec(body ?? "");
  if (!m) return null;
  return { action: m[1] as "approve" | "reject", reason: m[2] ?? null };
}

/**
 * Task 173 — executes a parsed ChatOps command from an `issue_comment`
 * webhook payload. Commenter must map to a DevOrbit user (by GitHub login)
 * with Maintainer+ role on the repo's org. Converges on the Task 70
 * Temporal approve/reject signals — same path as dashboard, Slack, email.
 *
 * Returns `{ handled: false }` when the comment carries no command so the
 * caller can fall through to the negotiation path (Tasks 170-172).
 */
export async function handleDevorbitCommentCommand(
  payload: unknown
): Promise<DevorbitCommandResult> {
  const parsed = commandPayloadSchema.safeParse(payload);
  if (!parsed.success || parsed.data.action !== "created") return { handled: false };
  const { comment, issue, repository } = parsed.data;

  const cmd = parseDevorbitCommand((comment.body ?? "").trim());
  if (!cmd) return { handled: false };
  if (isBotAuthor(comment.user?.login ?? null)) {
    return { handled: true, status: "denied", reason: "bot-authored comment" };
  }

  const [repo] = await db
    .select({
      id: repos.id,
      orgId: repos.orgId,
      fullName: repos.fullName,
      isActive: repos.isActive,
    })
    .from(repos)
    .where(eq(repos.githubRepoId, String(repository.id)))
    .limit(1);
  if (!repo || !repo.isActive) {
    return { handled: true, status: "denied", reason: "repository not connected" };
  }

  const login = comment.user?.login ?? "";
  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(sql`lower(${users.githubUsername}) = lower(${login})`, isNull(users.deletedAt)))
    .limit(1);
  if (!user) {
    return { handled: true, status: "denied", reason: "commenter has no linked DevOrbit user" };
  }

  const [membership] = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, repo.orgId), eq(orgMemberships.userId, user.id)))
    .limit(1);
  if (!membership || !hasRequiredRole(membership.role, "maintainer")) {
    return { handled: true, status: "denied", reason: "commenter lacks Maintainer+ role" };
  }

  // PR-scoped comment → run by PR number; plain issue comment → latest
  // awaiting run for the linked issue.
  let run: { id: string; temporalWorkflowId: string | null } | undefined;
  if (issue.pull_request) {
    [run] = await db
      .select({ id: runs.id, temporalWorkflowId: runs.temporalWorkflowId })
      .from(runs)
      .where(
        and(
          eq(runs.repoId, repo.id),
          eq(runs.prNumber, issue.number),
          eq(runs.status, "awaiting_approval")
        )
      )
      .orderBy(desc(runs.createdAt))
      .limit(1);
  } else {
    const [linked] = await db
      .select({ id: issues.id })
      .from(issues)
      .where(and(eq(issues.repoId, repo.id), eq(issues.githubIssueNumber, issue.number)))
      .limit(1);
    if (linked) {
      [run] = await db
        .select({ id: runs.id, temporalWorkflowId: runs.temporalWorkflowId })
        .from(runs)
        .where(and(eq(runs.issueId, linked.id), eq(runs.status, "awaiting_approval")))
        .orderBy(desc(runs.createdAt))
        .limit(1);
    }
  }
  if (!run) {
    return { handled: true, status: "denied", reason: "no run awaiting approval for this thread" };
  }

  const signal = cmd.action === "approve" ? "approve" : "reject";
  try {
    await signalRunWorkflow(run.temporalWorkflowId || run.id, signal, user.id);
  } catch (error: unknown) {
    const err = error as { name?: string };
    if (err?.name === "WorkflowNotFoundError") {
      return { handled: true, status: "denied", reason: "run workflow no longer active" };
    }
    throw error;
  }

  if (cmd.action === "approve") {
    await db
      .update(runs)
      .set({ status: "approved", approvedByUserId: user.id, updatedAt: new Date() })
      .where(eq(runs.id, run.id));
  } else {
    await db
      .update(runs)
      .set({
        status: "rejected",
        rejectionReason: cmd.reason ?? `Rejected via GitHub by @${login}`,
        updatedAt: new Date(),
      })
      .where(eq(runs.id, run.id));
  }

  try {
    await logAuditAction({
      orgId: repo.orgId,
      actorId: user.id,
      action: cmd.action === "approve" ? "run.approved" : "run.rejected",
      targetType: "run",
      targetId: run.id,
      metadata: { via: "github_comment", github_user: login },
    });
  } catch {
    // Non-fatal: signal already delivered.
  }

  return {
    handled: true,
    status: cmd.action === "approve" ? "approved" : "rejected",
    runId: run.id,
  };
}
