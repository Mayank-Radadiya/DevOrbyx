import { and, eq } from "drizzle-orm";

import { aiActions, db, orgs, repos, type AiActionStatus, type AiActionType } from "@/db";

export interface LogAiActionInput {
  repoFullName: string;
  installationId: number;
  actionType: AiActionType;
  githubNumber: number;
  githubUrl: string;
  summary: string;
  status: AiActionStatus;
}

/** Resolves a synced repository for tenant-local writes by the given installation. */
export async function findRepoForInstallation(repoFullName: string, installationId: number) {
  const matches = await db
    .select({ orgId: repos.orgId, id: repos.id })
    .from(repos)
    .innerJoin(orgs, eq(repos.orgId, orgs.id))
    .where(
      and(eq(repos.fullName, repoFullName), eq(orgs.githubInstallationId, String(installationId)))
    )
    .limit(2);
  // A reused name can point to more than one local record. Skip ambiguous attribution.
  return matches.length === 1 ? matches[0] : null;
}

/**
 * Append an AI action to the immutable audit ledger. Telemetry only — never
 * throws, so a logging failure can never fail the GitHub API response that the
 * Temporal worker depends on.
 */
export async function logAiAction(input: LogAiActionInput): Promise<void> {
  try {
    const repo = await findRepoForInstallation(input.repoFullName, input.installationId);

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
