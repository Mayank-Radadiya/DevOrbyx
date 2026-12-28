import { and, eq } from "drizzle-orm";
import { db, readDb, intakeRecords, repos, orgs, issues, type IntakeRecord } from "@/db";
import { getInstallationOctokit } from "@/lib/github";
import { createNotification } from "@/lib/notifications";
import { startIssueTriageWorkflow } from "@/lib/temporal";
import { DEVORBIT_INTAKE_LABEL } from "@/lib/github/ai-labels";

export { DEVORBIT_INTAKE_LABEL };

export interface CreateDraftIssueParams {
  intakeRecordId: string;
  repoId?: string;
  customTitle?: string;
  customDescription?: string;
}

export interface CreateDraftIssueResult {
  success: boolean;
  intakeRecordId: string;
  repoId: string;
  repoFullName: string;
  githubIssueNumber: number;
  githubIssueId: number;
  issueUrl: string;
  notificationId?: string;
  savedIssueId?: string;
}

export interface ConfirmDraftIssueParams {
  intakeRecordId?: string;
  repoId?: string;
  githubIssueNumber?: number;
  userId?: string;
}

export interface ConfirmDraftIssueResult {
  success: boolean;
  intakeRecordId?: string;
  repoId: string;
  repoFullName: string;
  issueNumber: number;
  triageEnqueued: boolean;
  workflowId?: string;
}

/**
 * Creates a draft GitHub issue via Octokit using the extracted title and description
 * from a pending intake record (Task 180).
 *
 * Scope & Constraints:
 * - Octokit client relies strictly on GitHub App installation with `issues: write` scope.
 * - Tags the created issue with the `devorbit-intake` label so it is visibly AI-drafted.
 * - Triggers Task 41 in-app notification service to alert the originating user with a direct link.
 * - Stores draft issue references in the local database and updates intake record metadata.
 * - Strictly stops short of automated AI triage until human confirmation.
 */
export async function createDraftIssueFromIntake(
  params: CreateDraftIssueParams
): Promise<CreateDraftIssueResult> {
  const { intakeRecordId, repoId: paramRepoId, customTitle, customDescription } = params;

  if (!intakeRecordId) {
    throw new Error("Missing required parameter: intakeRecordId");
  }

  // 1. Fetch pending intake record
  const [record] = await readDb
    .select()
    .from(intakeRecords)
    .where(eq(intakeRecords.id, intakeRecordId))
    .limit(1);

  if (!record) {
    throw new Error(`Intake record not found: "${intakeRecordId}"`);
  }

  if (record.status !== "pending") {
    throw new Error(
      `Cannot draft issue for intake record with status "${record.status}". Record must be "pending".`
    );
  }

  // 2. Resolve Target Repository
  const targetRepoId = paramRepoId || record.suggestedRepoId;
  if (!targetRepoId) {
    throw new Error(
      `No target repository specified or suggested for intake record "${intakeRecordId}"`
    );
  }

  // 3. Verify Repository and Tenant Isolation
  const [repo] = await readDb
    .select()
    .from(repos)
    .where(and(eq(repos.id, targetRepoId), eq(repos.orgId, record.orgId)))
    .limit(1);

  if (!repo) {
    throw new Error(
      `Repository "${targetRepoId}" not found or does not belong to organization "${record.orgId}"`
    );
  }

  if (!repo.isActive) {
    throw new Error(`Repository "${repo.fullName}" (${targetRepoId}) is currently inactive`);
  }

  // 4. Resolve GitHub App Installation ID from Organization
  const [org] = await readDb
    .select({
      id: orgs.id,
      githubInstallationId: orgs.githubInstallationId,
    })
    .from(orgs)
    .where(eq(orgs.id, record.orgId))
    .limit(1);

  if (!org || !org.githubInstallationId) {
    throw new Error(
      `Organization "${record.orgId}" does not have an active GitHub App installation configured`
    );
  }

  // 5. Instantiate Authenticated Octokit Scoped to Installation (issues: write)
  const octokit = getInstallationOctokit(org.githubInstallationId);

  const [owner, repoName] = repo.fullName.split("/");
  if (!owner || !repoName) {
    throw new Error(`Invalid repo.fullName format: "${repo.fullName}" (expected "owner/repo")`);
  }

  const title = (customTitle || record.extractedTitle || "Inbound Intake Issue")
    .trim()
    .slice(0, 255);
  const body = (
    customDescription ||
    record.extractedDescription ||
    "No description provided."
  ).trim();

  // 6. Create Draft Issue on GitHub with devorbit-intake label
  const { data: createdIssue } = await octokit.rest.issues.create({
    owner,
    repo: repoName,
    title,
    body,
    labels: [DEVORBIT_INTAKE_LABEL],
  });

  const issueNumber = createdIssue.number;
  const issueHtmlUrl =
    createdIssue.html_url || `https://github.com/${repo.fullName}/issues/${issueNumber}`;

  // 7. Upsert into local issues table with devorbit-intake label
  let savedIssueId: string | undefined;
  try {
    const [saved] = await db
      .insert(issues)
      .values({
        repoId: repo.id,
        githubIssueId: String(createdIssue.id),
        githubIssueNumber: issueNumber,
        title,
        body,
        state: "open",
        authorGithubUsername: createdIssue.user?.login || "devorbit-bot",
        labels: [DEVORBIT_INTAKE_LABEL],
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [issues.repoId, issues.githubIssueNumber],
        set: {
          githubIssueId: String(createdIssue.id),
          title,
          body,
          labels: [DEVORBIT_INTAKE_LABEL],
          updatedAt: new Date(),
        },
      })
      .returning({ id: issues.id });
    savedIssueId = saved?.id;
  } catch (dbErr) {
    console.warn(`[Draft Issue] Could not upsert local issue record:`, dbErr);
  }

  // 8. Update intake record with draft issue metadata
  const currentPayload =
    record.rawPayload && typeof record.rawPayload === "object" ? record.rawPayload : {};

  await db
    .update(intakeRecords)
    .set({
      suggestedRepoId: repo.id,
      rawPayload: {
        ...currentPayload,
        draftIssue: {
          githubIssueId: createdIssue.id,
          githubIssueNumber: issueNumber,
          htmlUrl: issueHtmlUrl,
          createdAt: new Date().toISOString(),
        },
      },
      updatedAt: new Date(),
    })
    .where(eq(intakeRecords.id, record.id));

  // 9. Notify Originating User via Notification Service (Task 41)
  let notificationId: string | undefined;
  try {
    const notif = await createNotification({
      userId: record.userId,
      orgId: record.orgId,
      type: "info",
      title: `Draft issue ready for review: ${title.slice(0, 80)}`,
      message: `A draft GitHub issue #${issueNumber} has been created in ${repo.fullName} from your inbound report. Please review or edit the draft before it proceeds to triage.`,
      actionUrl: issueHtmlUrl,
    });
    notificationId = notif.id;
  } catch (notifErr) {
    console.error("[Draft Issue] Failed to notify originating user:", notifErr);
  }

  return {
    success: true,
    intakeRecordId: record.id,
    repoId: repo.id,
    repoFullName: repo.fullName,
    githubIssueNumber: issueNumber,
    githubIssueId: createdIssue.id,
    issueUrl: issueHtmlUrl,
    notificationId,
    savedIssueId,
  };
}

/**
 * Confirms a draft issue, transitioning intake record status from 'pending' to 'confirmed'
 * and handing off execution to the standard AI issue triage pipeline (Task 64).
 */
export async function confirmDraftIssue(
  params: ConfirmDraftIssueParams
): Promise<ConfirmDraftIssueResult> {
  const { intakeRecordId, repoId: paramRepoId, githubIssueNumber: paramIssueNumber } = params;

  let record: IntakeRecord | undefined;
  let targetRepoId = paramRepoId;
  let issueNumber = paramIssueNumber;

  if (intakeRecordId) {
    const [found] = await readDb
      .select()
      .from(intakeRecords)
      .where(eq(intakeRecords.id, intakeRecordId))
      .limit(1);
    if (!found) {
      throw new Error("Intake record not found");
    }
    record = found;
  }

  if (record) {
    targetRepoId = targetRepoId || record.suggestedRepoId || undefined;
    const raw = record.rawPayload as Record<string, any> | undefined;
    if (!issueNumber && raw?.draftIssue?.githubIssueNumber) {
      issueNumber = Number(raw.draftIssue.githubIssueNumber);
    }
  }

  if (!targetRepoId || !issueNumber) {
    throw new Error(
      "Unable to identify target repository and GitHub issue number for confirmation"
    );
  }

  // 1. Fetch Repository and Organization
  const [repo] = await readDb
    .select()
    .from(repos)
    .where(and(eq(repos.id, targetRepoId), record ? eq(repos.orgId, record.orgId) : undefined))
    .limit(1);

  if (!repo) {
    throw new Error("Repository not found or does not belong to the intake organization");
  }

  const [org] = await readDb
    .select({
      id: orgs.id,
      githubInstallationId: orgs.githubInstallationId,
    })
    .from(orgs)
    .where(eq(orgs.id, repo.orgId))
    .limit(1);

  // 2. Fetch local issue record if available
  const [localIssue] = await readDb
    .select()
    .from(issues)
    .where(and(eq(issues.repoId, repo.id), eq(issues.githubIssueNumber, issueNumber)))
    .limit(1);

  const title = localIssue?.title || record?.extractedTitle || "Intake Issue";
  const body = localIssue?.body ?? record?.extractedDescription ?? "";
  const existingLabels = localIssue?.labels || [DEVORBIT_INTAKE_LABEL];
  const cleanedLabels = existingLabels.filter(
    (l) => l.toLowerCase() !== DEVORBIT_INTAKE_LABEL.toLowerCase()
  );

  // 3. Update local intake record status to 'confirmed'
  if (record) {
    await db
      .update(intakeRecords)
      .set({
        status: "confirmed",
        updatedAt: new Date(),
      })
      .where(eq(intakeRecords.id, record.id));
  }

  // 4. Update local issues table: remove devorbit-intake label
  if (localIssue) {
    await db
      .update(issues)
      .set({
        labels: cleanedLabels,
        updatedAt: new Date(),
      })
      .where(eq(issues.id, localIssue.id));
  }

  // 5. Remove devorbit-intake label from GitHub issue via Octokit (best-effort)
  if (org?.githubInstallationId) {
    try {
      const octokit = getInstallationOctokit(org.githubInstallationId);
      const [owner, repoName] = repo.fullName.split("/");
      if (owner && repoName) {
        await octokit.rest.issues.removeLabel({
          owner,
          repo: repoName,
          issue_number: issueNumber,
          name: DEVORBIT_INTAKE_LABEL,
        });
      }
    } catch (octokitErr) {
      // Non-fatal if user already removed the label manually on GitHub
      console.warn(
        `[Draft Confirmation] Note: Could not remove label "${DEVORBIT_INTAKE_LABEL}" via Octokit (may already be removed):`,
        octokitErr
      );
    }
  }

  // 6. Seamless Triage Handoff: Trigger Task 64 standard AI issue triage pipeline
  let triageEnqueued = false;
  let workflowId: string | undefined;

  if (repo.aiIssueTriageEnabled) {
    const handle = await startIssueTriageWorkflow({
      repoId: repo.id,
      orgId: repo.orgId,
      issueNumber,
      title,
      body,
      issueId: localIssue?.id,
      repoFullName: repo.fullName,
      installationId: org?.githubInstallationId ? parseInt(org.githubInstallationId, 10) : null,
      labels: cleanedLabels,
    });
    triageEnqueued = true;
    workflowId = handle.workflowId;
  }

  return {
    success: true,
    intakeRecordId: record?.id,
    repoId: repo.id,
    repoFullName: repo.fullName,
    issueNumber,
    triageEnqueued,
    workflowId,
  };
}
