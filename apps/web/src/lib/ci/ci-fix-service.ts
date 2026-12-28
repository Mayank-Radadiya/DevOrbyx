import { eq, sql } from "drizzle-orm";
import type { Octokit } from "@octokit/rest";
import { db, ciFailures, issues, orgs, repos, runs } from "@/db";
import { getInstallationOctokit } from "@/lib/github";
import { startRunWorkflow } from "@/lib/temporal";
import { logAuditAction } from "@/lib/audit-logger";
import { truncateCiLogs } from "./log-truncation";
import { CI_SYNTHETIC_LABELS } from "@/lib/github/ai-labels";

export interface ExtractCiLogsOptions {
  octokit: Octokit;
  owner: string;
  repo: string;
  eventType: string;
  externalRunId: string;
  logUrl?: string | null;
}

export interface ExtractCiLogsResult {
  success: boolean;
  logs: string;
  jobName?: string;
  error?: string;
  statusCode?: number;
}

/**
 * Downloads CI logs using the GitHub API (via Octokit).
 *
 * Supports:
 * - workflow_run: queries jobs, finds failed job, downloads job log text.
 * - check_run: queries check run details, output, and annotations.
 *
 * Edge cases:
 * - 404 / 410 (expired or inaccessible logs) are caught gracefully.
 */
export async function extractCiFailureLogs({
  octokit,
  owner,
  repo,
  eventType,
  externalRunId,
  logUrl,
}: ExtractCiLogsOptions): Promise<ExtractCiLogsResult> {
  try {
    if (eventType === "workflow_run" || externalRunId.startsWith("workflow_run:")) {
      const rawRunId = externalRunId.replace(/^workflow_run:/, "");
      const runId = parseInt(rawRunId, 10);
      if (Number.isNaN(runId)) {
        return {
          success: false,
          logs: "",
          error: `Invalid workflow run ID: ${rawRunId}`,
          statusCode: 400,
        };
      }

      // List jobs for workflow run to find the failing job
      let failingJobName: string | undefined;
      let failingJobId: number | undefined;

      try {
        const jobsResponse = await octokit.rest.actions.listJobsForWorkflowRun({
          owner,
          repo,
          run_id: runId,
        });

        const jobs = jobsResponse.data.jobs || [];
        const failedJob = jobs.find((j) => j.conclusion === "failure") || jobs[0];
        if (failedJob) {
          failingJobId = failedJob.id;
          failingJobName = failedJob.name;
        }
      } catch (err: unknown) {
        const status = (err as { status?: number })?.status;
        if (status === 404 || status === 410) {
          return {
            success: false,
            logs: "",
            error: `GitHub workflow run logs could not be retrieved because they have expired or are inaccessible (HTTP ${status}).`,
            statusCode: status,
          };
        }
      }

      // Download logs for the failing job if available, otherwise for the whole workflow run
      if (failingJobId !== undefined) {
        try {
          const logRes = await octokit.rest.actions.downloadJobLogsForWorkflowRun({
            owner,
            repo,
            job_id: failingJobId,
          });

          const logData = typeof logRes.data === "string" ? logRes.data : String(logRes.data || "");
          if (logData.trim()) {
            return {
              success: true,
              logs: logData,
              jobName: failingJobName,
            };
          }
        } catch (err: unknown) {
          const status = (err as { status?: number })?.status;
          if (status === 404 || status === 410) {
            return {
              success: false,
              logs: "",
              error: `GitHub job logs could not be retrieved because they have expired or are inaccessible (HTTP ${status}).`,
              statusCode: status,
            };
          }
        }
      }

      // Fallback: try downloadWorkflowRunLogs
      try {
        const runLogsRes = await octokit.rest.actions.downloadWorkflowRunLogs({
          owner,
          repo,
          run_id: runId,
        });
        const logData =
          typeof runLogsRes.data === "string" ? runLogsRes.data : String(runLogsRes.data || "");
        if (logData.trim()) {
          return {
            success: true,
            logs: logData,
            jobName: failingJobName,
          };
        }
      } catch (err: unknown) {
        const status = (err as { status?: number })?.status;
        if (status === 404 || status === 410) {
          return {
            success: false,
            logs: "",
            error: `GitHub workflow run logs could not be retrieved because they have expired or are inaccessible (HTTP ${status}).`,
            statusCode: status,
          };
        }
      }
    }

    if (eventType === "check_run" || externalRunId.startsWith("check_run:")) {
      const rawCheckRunId = externalRunId.replace(/^check_run:/, "");
      const checkRunId = parseInt(rawCheckRunId, 10);
      if (Number.isNaN(checkRunId)) {
        return {
          success: false,
          logs: "",
          error: `Invalid check run ID: ${rawCheckRunId}`,
          statusCode: 400,
        };
      }

      try {
        const checkRunRes = await octokit.rest.checks.get({
          owner,
          repo,
          check_run_id: checkRunId,
        });

        const checkRun = checkRunRes.data;
        const parts: string[] = [];

        if (checkRun.name) {
          parts.push(`Check Run: ${checkRun.name}`);
        }
        if (checkRun.output?.title) {
          parts.push(`Output Title: ${checkRun.output.title}`);
        }
        if (checkRun.output?.summary) {
          parts.push(`Output Summary:\n${checkRun.output.summary}`);
        }
        if (checkRun.output?.text) {
          parts.push(`Output Text:\n${checkRun.output.text}`);
        }

        // Also fetch annotations for detailed compiler / test error traces
        try {
          const annotationsRes = await octokit.rest.checks.listAnnotations({
            owner,
            repo,
            check_run_id: checkRunId,
          });
          const annotations = annotationsRes.data || [];
          if (annotations.length > 0) {
            parts.push("Annotations / Error Details:");
            for (const a of annotations) {
              const loc = a.path ? ` at ${a.path}:${a.start_line}` : "";
              parts.push(`- [${a.annotation_level || "failure"}] ${a.message}${loc}`);
              if (a.raw_details) {
                parts.push(`  Details: ${a.raw_details}`);
              }
            }
          }
        } catch {
          // Best effort annotations fetch
        }

        const logContent = parts.join("\n\n").trim();
        if (logContent) {
          return {
            success: true,
            logs: logContent,
            jobName: checkRun.name,
          };
        }
      } catch (err: unknown) {
        const status = (err as { status?: number })?.status;
        if (status === 404 || status === 410) {
          return {
            success: false,
            logs: "",
            error: `GitHub check run logs could not be retrieved because they have expired or are inaccessible (HTTP ${status}).`,
            statusCode: status,
          };
        }
      }
    }

    // Fallback: If direct log text was not obtained via Octokit Actions/Checks,
    // but logUrl was provided
    if (logUrl) {
      return {
        success: true,
        logs: `CI failure log reference: ${logUrl}\nAutomated extraction could not find raw plaintext stream directly from GitHub Actions. See URL for failure context.`,
      };
    }

    return {
      success: false,
      logs: "",
      error: "No CI log output found for this failure.",
      statusCode: 404,
    };
  } catch (error: unknown) {
    const err = error as { status?: number; message?: string };
    const status = err.status || 500;
    if (status === 404 || status === 410) {
      return {
        success: false,
        logs: "",
        error: `GitHub CI logs could not be retrieved because they have expired or are inaccessible (HTTP ${status}).`,
        statusCode: status,
      };
    }
    return {
      success: false,
      logs: "",
      error: err.message || "Failed to extract CI failure logs",
      statusCode: status,
    };
  }
}

export interface DispatchCiFixOptions {
  ciFailureId: string;
  userId: string;
  mockRawLogs?: string; // Used in unit tests for deterministic log injection
}

export interface DispatchCiFixResult {
  success: boolean;
  runId?: string;
  issueId?: string;
  workflowId?: string;
  error?: string;
  statusCode?: number;
}

/**
 * Dispatches an autonomous AI fix for a CI failure (Task 186):
 * 1. Validates the CI failure record and active repository status.
 * 2. Extracts raw CI logs via Octokit (gracefully halts if expired 404/410).
 * 3. Truncates the logs using the error-boundary truncation utility.
 * 4. Creates a synthetic issue in the database issues table.
 * 5. Updates ci_failures status to "fixing".
 * 6. Inserts a queued run row targeting the synthetic issue.
 * 7. Dispatches the standard RunWorkflow.
 */
export async function dispatchCiFix({
  ciFailureId,
  userId,
  mockRawLogs,
}: DispatchCiFixOptions): Promise<DispatchCiFixResult> {
  // 1. Fetch CI failure record
  const [ciFailure] = await db
    .select()
    .from(ciFailures)
    .where(eq(ciFailures.id, ciFailureId))
    .limit(1);

  if (!ciFailure) {
    return { success: false, error: "CI failure record not found", statusCode: 404 };
  }

  // 2. Fetch associated repository and org
  const [repo] = await db
    .select({
      id: repos.id,
      orgId: repos.orgId,
      fullName: repos.fullName,
      isActive: repos.isActive,
    })
    .from(repos)
    .where(eq(repos.id, ciFailure.repoId))
    .limit(1);

  if (!repo || !repo.isActive) {
    return {
      success: false,
      error: "Repository not found or is currently inactive",
      statusCode: 404,
    };
  }

  const [org] = await db
    .select({
      id: orgs.id,
      githubInstallationId: orgs.githubInstallationId,
    })
    .from(orgs)
    .where(eq(orgs.id, repo.orgId))
    .limit(1);

  let rawLogs = mockRawLogs;
  let jobName = ciFailure.jobName;

  // 3. Extract logs via GitHub API if not mocked
  if (rawLogs === undefined) {
    if (!org?.githubInstallationId) {
      return {
        success: false,
        error: "GitHub App is not installed for this organization",
        statusCode: 400,
      };
    }

    const [owner, repoName] = repo.fullName.split("/");
    if (!owner || !repoName) {
      return {
        success: false,
        error: `Invalid repository full name: ${repo.fullName}`,
        statusCode: 400,
      };
    }

    const octokit = getInstallationOctokit(org.githubInstallationId);
    const extractResult = await extractCiFailureLogs({
      octokit,
      owner,
      repo: repoName,
      eventType: ciFailure.eventType,
      externalRunId: ciFailure.externalRunId,
      logUrl: ciFailure.logUrl,
    });

    if (!extractResult.success) {
      return {
        success: false,
        error: extractResult.error || "Failed to extract CI failure logs",
        statusCode: extractResult.statusCode || 500,
      };
    }

    rawLogs = extractResult.logs;
    if (extractResult.jobName && !jobName) {
      jobName = extractResult.jobName;
    }
  }

  // 4. Truncate logs
  const truncatedLogs = truncateCiLogs(rawLogs || "", { maxLines: 500 });

  // 5. Create synthetic issue in database
  const minNumResult = await db
    .select({ minNum: sql<number>`COALESCE(MIN(${issues.githubIssueNumber}), 0)` })
    .from(issues)
    .where(eq(issues.repoId, repo.id));

  const minNum = Number(minNumResult[0]?.minNum ?? 0);
  const nextSyntheticNumber = Math.min(0, minNum) - 1;

  const jobLabel = jobName || ciFailure.eventType || "CI Check";
  const shortSha = ciFailure.commitSha.slice(0, 7);
  const title = `Fix CI failure: ${jobLabel} (${shortSha})`;

  const bodySections = [
    "## CI Failure Report",
    "",
    `**Job:** ${jobLabel}`,
    `**Commit:** ${ciFailure.commitSha}`,
    `**Branch:** ${ciFailure.branchName || "unknown"}`,
    `**Event:** ${ciFailure.eventType}`,
    ciFailure.logUrl ? `**Log URL:** [View full logs on GitHub](${ciFailure.logUrl})` : null,
    "",
    "### Truncated Failure Logs",
    "```",
    truncatedLogs,
    "```",
  ];
  const body = bodySections.filter(Boolean).join("\n");

  const [syntheticIssue] = await db
    .insert(issues)
    .values({
      repoId: repo.id,
      githubIssueId: `synthetic:ci_failure:${ciFailure.id}`,
      githubIssueNumber: nextSyntheticNumber,
      title,
      body,
      state: "open",
      authorGithubUsername: "devorbit-bot",
      labels: [...CI_SYNTHETIC_LABELS],
    })
    .returning({ id: issues.id });

  // 6. Update ci_failures status to 'fixing'
  await db
    .update(ciFailures)
    .set({
      status: "fixing",
      updatedAt: new Date(),
    })
    .where(eq(ciFailures.id, ciFailure.id));

  // 7. Create a run row in 'queued' status
  const [run] = await db
    .insert(runs)
    .values({
      repoId: repo.id,
      orgId: repo.orgId,
      issueId: syntheticIssue.id,
      status: "queued",
      triggeredByUserId: userId,
    })
    .returning({ id: runs.id });

  // 8. Start the standard RunWorkflow
  const handle = await startRunWorkflow({
    runId: run.id,
    repoId: repo.id,
    orgId: repo.orgId,
    title,
    body,
    issueId: syntheticIssue.id,
    ciFailureId: ciFailure.id,
    isSynthetic: true,
    triggeredByUserId: userId,
  });

  await db.update(runs).set({ temporalWorkflowId: handle.workflowId }).where(eq(runs.id, run.id));

  // 9. Audit log
  await logAuditAction({
    orgId: repo.orgId,
    actorId: userId,
    action: "ci_failure.fix_dispatched",
    targetType: "ci_failure",
    targetId: ciFailure.id,
    metadata: {
      runId: run.id,
      issueId: syntheticIssue.id,
      workflowId: handle.workflowId,
      jobName: jobLabel,
      commitSha: ciFailure.commitSha,
    },
  });

  return {
    success: true,
    runId: run.id,
    issueId: syntheticIssue.id,
    workflowId: handle.workflowId,
  };
}
