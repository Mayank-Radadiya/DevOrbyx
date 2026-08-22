import { eq } from "drizzle-orm";

import { db } from "@/db";
import { aiActions, repos, type AiActionStatus, type AiActionType } from "@/db";

export interface LogAiActionInput {
  repoFullName: string;
  actionType: AiActionType;
  githubNumber: number;
  githubUrl: string;
  summary: string;
  status: AiActionStatus;
}

/**
 * Append an AI action to the immutable audit ledger. Telemetry only — never
 * throws, so a logging failure can never fail the GitHub API response that the
 * Temporal worker depends on.
 */
export async function logAiAction(input: LogAiActionInput): Promise<void> {
  try {
    const [repo] = await db
      .select({ orgId: repos.orgId, id: repos.id })
      .from(repos)
      .where(eq(repos.fullName, input.repoFullName))
      .limit(1);

    if (!repo) {
      console.warn(
        `[AI Actions] Repo not found for "${input.repoFullName}"; skipping ${input.actionType} ledger entry`
      );
      return;
    }

    await db.insert(aiActions).values({
      orgId: repo.orgId,
      repoId: repo.id,
      actionType: input.actionType,
      githubNumber: input.githubNumber,
      githubUrl: input.githubUrl,
      summary: input.summary,
      status: input.status,
    });
  } catch (error) {
    console.warn("[AI Actions] Non-blocking telemetry failure:", error);
  }
}

/**
 * Map a PR review approval status to its AI action ledger status.
 */
export function mapApprovalStatusToActionStatus(approvalStatus: string): AiActionStatus {
  switch (approvalStatus.toUpperCase()) {
    case "APPROVE":
      return "approved";
    case "REQUEST_CHANGES":
      return "changes_requested";
    default:
      return "commented";
  }
}
