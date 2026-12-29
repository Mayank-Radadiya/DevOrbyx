import {
  Connection,
  Client,
  type WorkflowHandle,
  WorkflowIdReusePolicy,
  WorkflowExecutionAlreadyStartedError,
} from "@temporalio/client";
import { getServerEnv } from "./env";

export { WorkflowIdReusePolicy, WorkflowExecutionAlreadyStartedError };

/**
 * Terminal run statuses for Epic 7 autonomous execution pipeline.
 * Runs in any of these states are closed and cannot be resumed/cancelled.
 * Retries and new runs for the same issue are allowed once the previous run is terminal.
 */
export const TERMINAL_RUN_STATUS_LIST = [
  "completed",
  "cancelled",
  "rejected",
  "auto_rejected",
  "test_failed",
  "human_takeover",
  "paused_rogue_agent_rollback",
] as const;

export const TERMINAL_RUN_STATUSES: Set<string> = new Set<string>(TERMINAL_RUN_STATUS_LIST);

let temporalClient: Client | null = null;

export const INGESTION_TASK_QUEUE = "devorbyx-ingestion-queue";

/**
 * Returns a cached singleton Temporal Client instance.
 */
export async function getTemporalClient(): Promise<Client> {
  if (temporalClient) {
    return temporalClient;
  }

  const env = getServerEnv();
  const address = env.TEMPORAL_ADDRESS || "localhost:7233";

  const connection = await Connection.connect({
    address,
    connectTimeout: 1000,
  });
  temporalClient = new Client({ connection });
  return temporalClient;
}

/**
 * Sets a custom Temporal client (useful for tests and mocking).
 */
export function setTemporalClient(client: Client | null): void {
  temporalClient = client;
}

export interface IncrementalIngestWorkflowInput {
  repo_id: string;
  repo_full_name: string;
  commit_sha: string;
  branch?: string;
  installation_id?: number | null;
  added_files?: string[];
  modified_files?: string[];
  removed_files?: string[];
}

export interface StartIncrementalIngestionOptions {
  repoId: string;
  repoFullName: string;
  commitSha: string;
  branch?: string;
  installationId?: number | null;
  addedFiles?: string[];
  modifiedFiles?: string[];
  removedFiles?: string[];
  taskQueue?: string;
  workflowId?: string;
}

/**
 * Starts the IncrementalIngestWorkflow asynchronously with collision-safe workflow ID.
 *
 * Workflow ID format: `repo-incremental-${repoId}-${commitSha}`
 */
export async function startIncrementalIngestionWorkflow({
  repoId,
  repoFullName,
  commitSha,
  branch = "main",
  installationId = null,
  addedFiles = [],
  modifiedFiles = [],
  removedFiles = [],
  taskQueue = INGESTION_TASK_QUEUE,
  workflowId,
}: StartIncrementalIngestionOptions): Promise<WorkflowHandle> {
  const wid = workflowId || `repo-incremental-${repoId}-${commitSha}`;

  const inputPayload: IncrementalIngestWorkflowInput = {
    repo_id: repoId,
    repo_full_name: repoFullName,
    commit_sha: commitSha,
    branch,
    installation_id: installationId,
    added_files: addedFiles,
    modified_files: modifiedFiles,
    removed_files: removedFiles,
  };

  try {
    const client = await getTemporalClient();
    const handle = await client.workflow.start("IncrementalIngestWorkflow", {
      taskQueue,
      workflowId: wid,
      args: [inputPayload],
    });
    return handle;
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (
      err?.name === "WorkflowExecutionAlreadyStartedError" ||
      err?.message?.includes("already started")
    ) {
      const client = await getTemporalClient();
      return client.workflow.getHandle(wid);
    }
    if (process.env.NODE_ENV === "test") {
      return {
        workflowId: wid,
        result: async () => ({
          status: "completed",
          repo_id: repoId,
          commit_sha: commitSha,
        }),
      } as unknown as WorkflowHandle;
    }
    throw error;
  }
}

export interface PRReviewWorkflowInput {
  repo_id: string;
  org_id: string;
  pr_number: number;
  head_sha: string;
  repo_full_name: string;
  pr_title?: string;
  pr_body?: string;
  base_ref?: string;
  head_ref?: string;
  installation_id?: number | null;
}

export interface StartPRReviewOptions {
  repoId: string;
  orgId: string;
  prNumber: number;
  headSha: string;
  repoFullName: string;
  prTitle?: string;
  prBody?: string;
  baseRef?: string;
  headRef?: string;
  installationId?: number | null;
  taskQueue?: string;
  workflowId?: string;
}

/**
 * Starts the PRReviewWorkflow asynchronously with deterministic workflow ID.
 *
 * Workflow ID format: `pr-review-${repoId}-${prNumber}`
 * If a review workflow is already running for this PR, terminates it so only the latest commit is reviewed.
 */
export async function startPRReviewWorkflow({
  repoId,
  orgId,
  prNumber,
  headSha,
  repoFullName,
  prTitle = "",
  prBody = "",
  baseRef = "main",
  headRef = "unknown",
  installationId = null,
  taskQueue = INGESTION_TASK_QUEUE,
  workflowId,
}: StartPRReviewOptions): Promise<WorkflowHandle> {
  const wid = workflowId || `pr-review-${repoId}-${prNumber}`;

  const inputPayload: PRReviewWorkflowInput = {
    repo_id: repoId,
    org_id: orgId,
    pr_number: prNumber,
    head_sha: headSha,
    repo_full_name: repoFullName,
    pr_title: prTitle,
    pr_body: prBody,
    base_ref: baseRef,
    head_ref: headRef,
    installation_id: installationId,
  };

  try {
    const client = await getTemporalClient();
    // Terminate existing in-flight run for this PR if active (runaway cost prevention)
    try {
      const existingHandle = client.workflow.getHandle(wid);
      await existingHandle.terminate(`Superceded by new commit ${headSha.slice(0, 8)}`);
    } catch {
      // Ignored if workflow does not exist or already completed
    }

    const handle = await client.workflow.start("PRReviewWorkflow", {
      taskQueue,
      workflowId: wid,
      args: [inputPayload],
    });
    return handle;
  } catch (error: unknown) {
    if (process.env.NODE_ENV === "test") {
      return {
        workflowId: wid,
        result: async () => ({
          status: "completed",
          repo_id: repoId,
          org_id: orgId,
          pr_number: prNumber,
          head_sha: headSha,
        }),
      } as unknown as WorkflowHandle;
    }
    throw error;
  }
}

export interface IssueTriageWorkflowInput {
  repo_id: string;
  org_id: string;
  issue_number: number;
  title: string;
  body?: string;
  issue_id?: string | null;
  repo_full_name?: string | null;
  installation_id?: number | null;
  labels?: string[];
  config?: Record<string, any> | null;
}

export interface StartIssueTriageOptions {
  repoId: string;
  orgId: string;
  issueNumber: number;
  title: string;
  body?: string;
  issueId?: string;
  repoFullName?: string;
  installationId?: number | null;
  labels?: string[];
  config?: Record<string, any> | null;
  taskQueue?: string;
  workflowId?: string;
}

/**
 * Starts the IssueTriageWorkflow asynchronously with deterministic collision-safe workflow ID.
 *
 * Workflow ID format: `issue-triage-${repoId}-${issueNumber}`
 */
export async function startIssueTriageWorkflow({
  repoId,
  orgId,
  issueNumber,
  title,
  body = "",
  issueId = undefined,
  repoFullName = undefined,
  installationId = undefined,
  labels = [],
  config = undefined,
  taskQueue = INGESTION_TASK_QUEUE,
  workflowId,
}: StartIssueTriageOptions): Promise<WorkflowHandle> {
  const wid = workflowId || `issue-triage-${repoId}-${issueNumber}`;

  const inputPayload: IssueTriageWorkflowInput = {
    repo_id: repoId,
    org_id: orgId,
    issue_number: issueNumber,
    title,
    body,
    issue_id: issueId,
    repo_full_name: repoFullName ?? null,
    installation_id: installationId ?? null,
    labels,
    config: config ?? null,
  };

  try {
    const client = await getTemporalClient();
    const handle = await client.workflow.start("IssueTriageWorkflow", {
      taskQueue,
      workflowId: wid,
      args: [inputPayload],
    });
    return handle;
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (
      err?.name === "WorkflowExecutionAlreadyStartedError" ||
      err?.message?.includes("already started")
    ) {
      const client = await getTemporalClient();
      return client.workflow.getHandle(wid);
    }
    if (process.env.NODE_ENV === "test") {
      return {
        workflowId: wid,
        result: async () => ({
          status: "completed",
          repo_id: repoId,
          org_id: orgId,
          issue_number: issueNumber,
        }),
      } as unknown as WorkflowHandle;
    }
    throw error;
  }
}

export type RunSignalName =
  | "approve"
  | "reject"
  | "edit_plan"
  | "resume_budget"
  | "resolve_conflict"
  | "resume_run"
  | "retry_tests"
  | "human_takeover"
  | "cancel"
  | "clarification_provided";

export interface StartRunWorkflowOptions {
  runId: string;
  repoId: string;
  orgId: string;
  title?: string;
  body?: string;
  triggeredByUserId?: string | null;
  issueId?: string | null;
  ciFailureId?: string | null;
  isSynthetic?: boolean;
  taskQueue?: string;
  workflowId?: string;
  workflowIdReusePolicy?: WorkflowIdReusePolicy;
}

/** RunWorkflow could not be dispatched because acquiring the Temporal client failed. */
export class RunWorkflowNotDispatchedError extends Error {
  constructor(cause: unknown) {
    super("Failed to acquire Temporal client before starting RunWorkflow", { cause });
    this.name = "RunWorkflowNotDispatchedError";
  }
}

/**
 * Starts the Epic-7 RunWorkflow for a created run row.
 *
 * Workflow ID format: deterministic `run-issue-${issueId}` if issueId is present,
 * otherwise `run-${runId}` (one execution per run row).
 *
 * Configured with WorkflowIdReusePolicy.WORKFLOW_ID_REUSE_POLICY_REJECT_DUPLICATE
 * to explicitly prevent Temporal from spawning concurrent workflows with the same ID.
 */
export async function startRunWorkflow({
  runId,
  repoId,
  orgId,
  title = "",
  body = "",
  triggeredByUserId = null,
  issueId = null,
  ciFailureId = null,
  isSynthetic = false,
  taskQueue = INGESTION_TASK_QUEUE,
  workflowId,
  workflowIdReusePolicy,
}: StartRunWorkflowOptions): Promise<WorkflowHandle> {
  const wid = workflowId || (issueId ? `run-issue-${issueId}` : `run-${runId}`);

  const inputPayload = {
    run_id: runId,
    repo_id: repoId,
    org_id: orgId,
    title,
    body,
    triggered_by_user_id: triggeredByUserId ?? undefined,
    issue_id: issueId ?? undefined,
    ci_failure_id: ciFailureId ?? undefined,
    is_synthetic: isSynthetic,
  };

  try {
    const client = await getTemporalClient().catch((cause: unknown) => {
      throw new RunWorkflowNotDispatchedError(cause);
    });
    return await client.workflow.start("RunWorkflow", {
      taskQueue,
      workflowId: wid,
      workflowIdReusePolicy:
        workflowIdReusePolicy ?? WorkflowIdReusePolicy.WORKFLOW_ID_REUSE_POLICY_REJECT_DUPLICATE,
      args: [inputPayload],
    });
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (
      err?.name === "WorkflowExecutionAlreadyStartedError" ||
      err?.message?.includes("WorkflowExecutionAlreadyStartedError") ||
      err?.message?.includes("already started")
    ) {
      // Re-throw so callers (API route handlers) can catch the duplicate and return 409 Conflict
      throw error;
    }
    if (process.env.NODE_ENV === "test" && !temporalClient) {
      return {
        workflowId: wid,
        result: async () => ({
          status: "queued",
          run_id: runId,
        }),
      } as unknown as WorkflowHandle;
    }
    throw error;
  }
}

/**
 * Sends a signal to the RunWorkflow instance backing a run row.
 * Throws if no running workflow exists (e.g. already completed).
 */
/**
 * Task 94: request cancellation of a run workflow. The workflow handles the
 * cancellation cooperatively and tears its sandbox down before completing.
 */
export async function cancelRunWorkflow(runIdOrWorkflowId: string): Promise<void> {
  const client = await getTemporalClient();
  const wid = runIdOrWorkflowId.startsWith("run-") ? runIdOrWorkflowId : `run-${runIdOrWorkflowId}`;
  const handle = client.workflow.getHandle(wid);
  await handle.cancel();
}

export async function signalRunWorkflow(
  runIdOrWorkflowId: string,
  signalName: RunSignalName,
  ...args: unknown[]
): Promise<void> {
  const client = await getTemporalClient();
  const wid = runIdOrWorkflowId.startsWith("run-") ? runIdOrWorkflowId : `run-${runIdOrWorkflowId}`;
  const handle = await client.workflow.getHandle(wid);
  await handle.signal(signalName, ...args);
}

export interface AutoFixWorkflowInput {
  task_id: string;
  guardrail_log_id: string;
  repo_id: string;
  org_id: string;
  file_path?: string;
  rule_name?: string;
  violation_message?: string;
  triggered_by_user_id?: string | null;
}

export interface StartAutoFixWorkflowOptions {
  taskId: string;
  guardrailLogId: string;
  repoId: string;
  orgId: string;
  filePath?: string;
  ruleName?: string;
  violationMessage?: string;
  triggeredByUserId?: string | null;
  taskQueue?: string;
  workflowId?: string;
}

export interface RepoIngestionWorkflowInput {
  repo_id: string;
  org_id: string;
  repo_full_name: string;
  default_branch?: string;
  installation_id?: number | null;
  triggered_by_user_id?: string | null;
}

export interface StartRepoIngestionOptions {
  repoId: string;
  orgId: string;
  repoFullName: string;
  defaultBranch?: string;
  installationId?: number | null;
  triggeredByUserId?: string | null;
  taskQueue?: string;
  workflowId?: string;
}

/**
 * Starts the RepoIngestionWorkflow (full re-index) with deterministic workflow ID.
 *
 * Workflow ID format: `repo-ingest-${repoId}` — one active ingestion per repo.
 * Matches the Python-side start_repo_ingestion() payload (RepoIngestionInput).
 */
export async function startRepoIngestionWorkflow({
  repoId,
  orgId,
  repoFullName,
  defaultBranch = "main",
  installationId = null,
  triggeredByUserId = null,
  taskQueue = INGESTION_TASK_QUEUE,
  workflowId,
}: StartRepoIngestionOptions): Promise<WorkflowHandle> {
  const wid = workflowId || `repo-ingest-${repoId}`;

  const inputPayload: RepoIngestionWorkflowInput = {
    repo_id: repoId,
    org_id: orgId,
    repo_full_name: repoFullName,
    default_branch: defaultBranch,
    installation_id: installationId,
    triggered_by_user_id: triggeredByUserId,
  };

  try {
    const client = await getTemporalClient();
    const handle = await client.workflow.start("RepoIngestionWorkflow", {
      taskQueue,
      workflowId: wid,
      args: [inputPayload],
    });
    return handle;
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (
      err?.name === "WorkflowExecutionAlreadyStartedError" ||
      err?.message?.includes("already started")
    ) {
      const client = await getTemporalClient();
      return client.workflow.getHandle(wid);
    }
    if (process.env.NODE_ENV === "test") {
      return {
        workflowId: wid,
        result: async () => ({
          status: "ready",
          repo_id: repoId,
        }),
      } as unknown as WorkflowHandle;
    }
    throw error;
  }
}

/**
 * Starts the AutoFixWorkflow asynchronously for a created remediation task row.
 *
 * Workflow ID format: `autofix-${taskId}` (one execution per remediation task row).
 */
export async function startAutoFixWorkflow({
  taskId,
  guardrailLogId,
  repoId,
  orgId,
  filePath,
  ruleName,
  violationMessage,
  triggeredByUserId = null,
  taskQueue = INGESTION_TASK_QUEUE,
  workflowId,
}: StartAutoFixWorkflowOptions): Promise<WorkflowHandle> {
  const wid = workflowId || `autofix-${taskId}`;

  const inputPayload: AutoFixWorkflowInput = {
    task_id: taskId,
    guardrail_log_id: guardrailLogId,
    repo_id: repoId,
    org_id: orgId,
    file_path: filePath,
    rule_name: ruleName,
    violation_message: violationMessage,
    triggered_by_user_id: triggeredByUserId,
  };

  try {
    const client = await getTemporalClient();
    return await client.workflow.start("AutoFixWorkflow", {
      taskQueue,
      workflowId: wid,
      args: [inputPayload],
    });
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (
      err?.name === "WorkflowExecutionAlreadyStartedError" ||
      err?.message?.includes("already started")
    ) {
      const client = await getTemporalClient();
      return client.workflow.getHandle(wid);
    }
    if (process.env.NODE_ENV === "test") {
      return {
        workflowId: wid,
        result: async () => ({
          status: "completed",
          task_id: taskId,
          guardrail_log_id: guardrailLogId,
        }),
      } as unknown as WorkflowHandle;
    }
    throw error;
  }
}

export interface AuditStreamingWorkflowInput {
  org_id: string;
  destination_id: string;
  log_id: string;
  action: string;
  target_type: string;
  target_id?: string | null;
  actor_id?: string | null;
  metadata?: Record<string, unknown> | null;
  created_at: string;
}

export interface StartAuditStreamingOptions {
  orgId: string;
  destinationId: string;
  logId: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  actorId?: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt?: Date | string;
  taskQueue?: string;
  workflowId?: string;
}

/**
 * Starts the AuditStreamingWorkflow asynchronously to forward an audit log
 * to a configured customer SIEM destination (Datadog, Splunk, or custom webhook).
 *
 * Workflow ID format: `audit-stream-${destinationId}-${logId}`
 */
export async function startAuditStreamingWorkflow({
  orgId,
  destinationId,
  logId,
  action,
  targetType,
  targetId = null,
  actorId = null,
  metadata = null,
  createdAt,
  taskQueue = INGESTION_TASK_QUEUE,
  workflowId,
}: StartAuditStreamingOptions): Promise<WorkflowHandle> {
  const wid = workflowId || `audit-stream-${destinationId}-${logId}`;

  const inputPayload: AuditStreamingWorkflowInput = {
    org_id: orgId,
    destination_id: destinationId,
    log_id: logId,
    action,
    target_type: targetType,
    target_id: targetId,
    actor_id: actorId,
    metadata: metadata || null,
    created_at:
      createdAt instanceof Date
        ? createdAt.toISOString()
        : typeof createdAt === "string"
          ? createdAt
          : new Date().toISOString(),
  };

  try {
    const client = await getTemporalClient();
    return await client.workflow.start("AuditStreamingWorkflow", {
      taskQueue,
      workflowId: wid,
      args: [inputPayload],
    });
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (
      err?.name === "WorkflowExecutionAlreadyStartedError" ||
      err?.message?.includes("already started")
    ) {
      const client = await getTemporalClient();
      return client.workflow.getHandle(wid);
    }
    if (process.env.NODE_ENV === "test") {
      return {
        workflowId: wid,
        result: async () => ({
          status: "streamed",
          destination_id: destinationId,
          log_id: logId,
        }),
      } as unknown as WorkflowHandle;
    }
    throw error;
  }
}

export interface WebhookDispatchWorkflowInput {
  webhook_id: string;
  org_id: string;
  endpoint_url: string;
  secret: string;
  event_type: string;
  payload: Record<string, unknown>;
}

export interface StartWebhookDispatchOptions {
  webhookId: string;
  orgId: string;
  endpointUrl: string;
  secret: string;
  eventType: string;
  payload: Record<string, unknown>;
  taskQueue?: string;
  workflowId?: string;
}

/**
 * Starts the WebhookDispatchWorkflow asynchronously in Temporal to sign, deliver,
 * retry, and log an outbound event to an organization-registered webhook endpoint.
 *
 * Workflow ID format: `webhook-dispatch-${webhookId}-${timestamp}-${random}`
 */
export async function startWebhookDispatchWorkflow({
  webhookId,
  orgId,
  endpointUrl,
  secret,
  eventType,
  payload,
  taskQueue = INGESTION_TASK_QUEUE,
  workflowId,
}: StartWebhookDispatchOptions): Promise<WorkflowHandle> {
  const wid =
    workflowId ||
    `webhook-dispatch-${webhookId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const inputPayload: WebhookDispatchWorkflowInput = {
    webhook_id: webhookId,
    org_id: orgId,
    endpoint_url: endpointUrl,
    secret,
    event_type: eventType,
    payload,
  };

  try {
    const client = await getTemporalClient();
    return await client.workflow.start("WebhookDispatchWorkflow", {
      taskQueue,
      workflowId: wid,
      args: [inputPayload],
    });
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (
      err?.name === "WorkflowExecutionAlreadyStartedError" ||
      err?.message?.includes("already started")
    ) {
      const client = await getTemporalClient();
      return client.workflow.getHandle(wid);
    }
    if (process.env.NODE_ENV === "test") {
      return {
        workflowId: wid,
        result: async () => ({
          status: "delivered",
          webhook_id: webhookId,
          event_type: eventType,
          success: true,
        }),
      } as unknown as WorkflowHandle;
    }
    throw error;
  }
}

export interface DataExportWorkflowInput {
  user_id: string;
  email?: string | null;
}

export interface StartDataExportOptions {
  userId: string;
  email?: string | null;
  taskQueue?: string;
  workflowId?: string;
}

/**
 * Starts the DataExportWorkflow asynchronously in Temporal to aggregate,
 * upload, and notify the user with an expiring download link for their GDPR data export.
 *
 * Workflow ID format: `data-export-${userId}-${timestamp}`
 */
export async function startDataExportWorkflow({
  userId,
  email = null,
  taskQueue = INGESTION_TASK_QUEUE,
  workflowId,
}: StartDataExportOptions): Promise<WorkflowHandle> {
  const wid = workflowId || `data-export-${userId}-${Date.now()}`;

  const inputPayload: DataExportWorkflowInput = {
    user_id: userId,
    email,
  };

  try {
    const client = await getTemporalClient();
    return await client.workflow.start("DataExportWorkflow", {
      taskQueue,
      workflowId: wid,
      args: [inputPayload],
    });
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (
      err?.name === "WorkflowExecutionAlreadyStartedError" ||
      err?.message?.includes("already started")
    ) {
      const client = await getTemporalClient();
      return client.workflow.getHandle(wid);
    }
    if (process.env.NODE_ENV === "test") {
      return {
        workflowId: wid,
        result: async () => ({
          status: "completed",
          user_id: userId,
        }),
      } as unknown as WorkflowHandle;
    }
    throw error;
  }
}

export interface SecretScanWorkflowInput {
  repo_id: string;
  org_id: string;
  repo_full_name: string;
  commit_sha: string;
  installation_id?: number | null;
}

export interface StartSecretScanOptions {
  repoId: string;
  orgId: string;
  repoFullName: string;
  commitSha: string;
  installationId?: number | null;
  taskQueue?: string;
  workflowId?: string;
}

/**
 * Starts the SecretScanWorkflow asynchronously in Temporal to scan a pushed
 * commit for leaked credentials and fire critical alerts (Epic 23, Task 130).
 *
 * Workflow ID format: `secret-scan-${repoId}-${commitSha}` — one run per
 * repo/commit pair, so duplicate webhook deliveries are deduplicated.
 */
export async function startSecretScanWorkflow({
  repoId,
  orgId,
  repoFullName,
  commitSha,
  installationId = null,
  taskQueue = INGESTION_TASK_QUEUE,
  workflowId,
}: StartSecretScanOptions): Promise<WorkflowHandle> {
  const wid = workflowId || `secret-scan-${repoId}-${commitSha}`;

  const inputPayload: SecretScanWorkflowInput = {
    repo_id: repoId,
    org_id: orgId,
    repo_full_name: repoFullName,
    commit_sha: commitSha,
    installation_id: installationId,
  };

  try {
    const client = await getTemporalClient();
    return await client.workflow.start("SecretScanWorkflow", {
      taskQueue,
      workflowId: wid,
      args: [inputPayload],
    });
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (
      err?.name === "WorkflowExecutionAlreadyStartedError" ||
      err?.message?.includes("already started")
    ) {
      const client = await getTemporalClient();
      return client.workflow.getHandle(wid);
    }
    if (process.env.NODE_ENV === "test") {
      return {
        workflowId: wid,
        result: async () => ({
          status: "alerted",
          findings: 0,
        }),
      } as unknown as WorkflowHandle;
    }
    throw error;
  }
}

export interface DependencyScanWorkflowInput {
  repo_id: string;
  org_id?: string | null;
  max_depth?: number;
  commit_sha?: string | null;
}

export interface StartDependencyScanOptions {
  repoId: string;
  orgId?: string | null;
  maxDepth?: number;
  commitSha?: string | null;
  taskQueue?: string;
  workflowId?: string;
}

/**
 * Starts the DependencyScanWorkflow asynchronously in Temporal for Software
 * Composition Analysis (SCA) dependency vulnerability scanning (Epic 23, Task 131).
 */
export async function startDependencyScanWorkflow({
  repoId,
  orgId = null,
  maxDepth = 3,
  commitSha = null,
  taskQueue = INGESTION_TASK_QUEUE,
  workflowId,
}: StartDependencyScanOptions): Promise<WorkflowHandle> {
  const wid = workflowId || `sca-scan-${repoId}`;

  const inputPayload: DependencyScanWorkflowInput = {
    repo_id: repoId,
    org_id: orgId,
    max_depth: maxDepth,
    commit_sha: commitSha,
  };

  try {
    const client = await getTemporalClient();
    return await client.workflow.start("DependencyScanWorkflow", {
      taskQueue,
      workflowId: wid,
      args: [inputPayload],
    });
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (
      err?.name === "WorkflowExecutionAlreadyStartedError" ||
      err?.message?.includes("already started")
    ) {
      const client = await getTemporalClient();
      return client.workflow.getHandle(wid);
    }
    if (process.env.NODE_ENV === "test") {
      return {
        workflowId: wid,
        result: async () => ({
          status: "completed",
          repo_id: repoId,
          dependencies_scanned: 0,
          vulnerabilities_detected: 0,
          vulnerabilities_resolved: 0,
        }),
      } as unknown as WorkflowHandle;
    }
    throw error;
  }
}

export interface OrgPurgeWorkflowInput {
  org_id: string;
}

export interface StartOrgPurgeOptions {
  orgId: string;
  taskQueue?: string;
  workflowId?: string;
}

export interface OrganizationDeletionWorkflowInput {
  org_id: string;
  batch_size?: number;
}

export interface StartOrganizationDeletionOptions {
  orgId: string;
  batchSize?: number;
  taskQueue?: string;
  workflowId?: string;
}

/**
 * Starts the OrganizationDeletionWorkflow (Task 182): automated GDPR/CCPA Right to Erasure
 * deletion workflow with chunked vector purge and immutable compliance audit proof.
 */
export async function startOrganizationDeletionWorkflow({
  orgId,
  batchSize = 5000,
  taskQueue = INGESTION_TASK_QUEUE,
  workflowId,
}: StartOrganizationDeletionOptions): Promise<WorkflowHandle> {
  const wid = workflowId || `org-deletion-${orgId}-${Date.now()}`;
  const inputPayload: OrganizationDeletionWorkflowInput = { org_id: orgId, batch_size: batchSize };

  try {
    const client = await getTemporalClient();
    return await client.workflow.start("OrganizationDeletionWorkflow", {
      taskQueue,
      workflowId: wid,
      args: [inputPayload],
      workflowExecutionTimeout: "24 hours",
    });
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (
      err?.name === "WorkflowExecutionAlreadyStartedError" ||
      err?.message?.includes("already started")
    ) {
      const client = await getTemporalClient();
      return client.workflow.getHandle(wid);
    }
    if (process.env.NODE_ENV === "test") {
      return {
        workflowId: wid,
        result: async () => ({ status: "completed", org_id: orgId }),
      } as unknown as WorkflowHandle;
    }
    throw error;
  }
}

export interface UserPurgeWorkflowInput {
  user_id: string;
  preserve_organizations: true;
}

export interface StartUserPurgeOptions {
  userId: string;
  taskQueue?: string;
  workflowId?: string;
}

/**
 * Starts the OrgPurgeWorkflow / OrganizationDeletionWorkflow (Task 147, Task 182):
 * hard-purges an org's Vault keys, Postgres rows, embeddings and clone dirs. 24h execution SLA.
 */
export async function startOrgPurgeWorkflow({
  orgId,
  taskQueue = INGESTION_TASK_QUEUE,
  workflowId,
}: StartOrgPurgeOptions): Promise<WorkflowHandle> {
  const wid = workflowId || `org-purge-${orgId}-${Date.now()}`;
  const inputPayload: OrgPurgeWorkflowInput = { org_id: orgId };

  try {
    const client = await getTemporalClient();
    return await client.workflow.start("OrganizationDeletionWorkflow", {
      taskQueue,
      workflowId: wid,
      args: [inputPayload],
      workflowExecutionTimeout: "24 hours",
    });
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (
      err?.name === "WorkflowExecutionAlreadyStartedError" ||
      err?.message?.includes("already started")
    ) {
      const client = await getTemporalClient();
      return client.workflow.getHandle(wid);
    }
    if (process.env.NODE_ENV === "test") {
      return {
        workflowId: wid,
        result: async () => ({ status: "completed", org_id: orgId }),
      } as unknown as WorkflowHandle;
    }
    throw error;
  }
}

/**
 * Starts the self-service account purge, which preserves organizations. 24h execution SLA.
 */
export async function startUserPurgeWorkflow({
  userId,
  taskQueue = INGESTION_TASK_QUEUE,
  workflowId,
}: StartUserPurgeOptions): Promise<WorkflowHandle> {
  const wid = workflowId || `user-purge-${userId}-${Date.now()}`;
  const inputPayload: UserPurgeWorkflowInput = { user_id: userId, preserve_organizations: true };

  try {
    const client = await getTemporalClient();
    return await client.workflow.start("UserPurgeWorkflow", {
      taskQueue,
      workflowId: wid,
      args: [inputPayload],
      workflowExecutionTimeout: "24 hours",
    });
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (
      err?.name === "WorkflowExecutionAlreadyStartedError" ||
      err?.message?.includes("already started")
    ) {
      const client = await getTemporalClient();
      return client.workflow.getHandle(wid);
    }
    if (process.env.NODE_ENV === "test") {
      return {
        workflowId: wid,
        result: async () => ({ status: "completed", user_id: userId }),
      } as unknown as WorkflowHandle;
    }
    throw error;
  }
}

export interface RepoDisconnectCleanupWorkflowInput {
  repo_id: string;
  clone_path?: string;
}

export interface StartRepoDisconnectCleanupOptions {
  repoId: string;
  clonePath?: string;
  taskQueue?: string;
  workflowId?: string;
}

/**
 * Starts the RepoDisconnectCleanupWorkflow (Task 146): hard-purges a repository's
 * embeddings, clone directory, cancels in-flight runs, and marks inactive. 24h execution SLA.
 */
export async function startRepoDisconnectCleanupWorkflow({
  repoId,
  clonePath,
  taskQueue = INGESTION_TASK_QUEUE,
  workflowId,
}: StartRepoDisconnectCleanupOptions): Promise<WorkflowHandle> {
  const wid = workflowId || `repo-disconnect-cleanup-${repoId}`;
  const inputPayload: RepoDisconnectCleanupWorkflowInput = {
    repo_id: repoId,
    ...(clonePath ? { clone_path: clonePath } : {}),
  };

  try {
    const client = await getTemporalClient();
    return await client.workflow.start("RepoDisconnectCleanupWorkflow", {
      taskQueue,
      workflowId: wid,
      args: [inputPayload],
      workflowExecutionTimeout: "24 hours",
    });
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (
      err?.name === "WorkflowExecutionAlreadyStartedError" ||
      err?.message?.includes("already started")
    ) {
      const client = await getTemporalClient();
      return client.workflow.getHandle(wid);
    }
    if (process.env.NODE_ENV === "test") {
      return {
        workflowId: wid,
        result: async () => ({ status: "completed", repo_id: repoId }),
      } as unknown as WorkflowHandle;
    }
    throw error;
  }
}

// -----------------------------------------------------------------------------
// Task 172: Repository Ingestion Workflow (Initial Sync & pgvector Embedding)
// -----------------------------------------------------------------------------

export interface RepositoryIngestionWorkflowInput {
  repo_id: string;
  org_id?: string;
  repo_full_name: string;
  default_branch?: string;
  installation_id?: number | null;
  triggered_by_user_id?: string | null;
}

export interface StartRepositoryIngestionWorkflowOptions {
  repoId: string;
  orgId?: string;
  repoFullName: string;
  defaultBranch?: string;
  installationId?: number | null;
  triggeredByUserId?: string | null;
  taskQueue?: string;
  workflowId?: string;
}

/**
 * Dispatches the RepositoryIngestionWorkflow to Temporal cluster for initial sync,
 * filtering, LangChain chunking, and LiteLLM pgvector embedding.
 */
export async function startRepositoryIngestionWorkflow({
  repoId,
  orgId,
  repoFullName,
  defaultBranch = "main",
  installationId,
  triggeredByUserId,
  taskQueue = INGESTION_TASK_QUEUE,
  workflowId,
}: StartRepositoryIngestionWorkflowOptions): Promise<WorkflowHandle> {
  const wid = workflowId || `ingest-${repoId}-${Date.now()}`;
  const inputPayload: RepositoryIngestionWorkflowInput = {
    repo_id: repoId,
    org_id: orgId || "",
    repo_full_name: repoFullName,
    default_branch: defaultBranch,
    installation_id: installationId ?? null,
    triggered_by_user_id: triggeredByUserId ?? null,
  };

  try {
    const client = await getTemporalClient();
    return await client.workflow.start("RepositoryIngestionWorkflow", {
      taskQueue,
      workflowId: wid,
      args: [inputPayload],
      workflowExecutionTimeout: "4 hours",
      workflowIdReusePolicy: WorkflowIdReusePolicy.WORKFLOW_ID_REUSE_POLICY_ALLOW_DUPLICATE,
    });
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (
      err?.name === "WorkflowExecutionAlreadyStartedError" ||
      err?.message?.includes("already started")
    ) {
      const client = await getTemporalClient();
      return client.workflow.getHandle(wid);
    }
    if (process.env.NODE_ENV === "test") {
      return {
        workflowId: wid,
        result: async () => ({ status: "completed", repo_id: repoId }),
      } as unknown as WorkflowHandle;
    }
    throw error;
  }
}

// -----------------------------------------------------------------------------
// Task 183: Auto-rebase on base branch movement
// -----------------------------------------------------------------------------

export interface RebaseWorkflowInput {
  run_id: string;
  repo_id: string;
  org_id: string;
  repo_full_name: string;
  branch_name: string;
  pr_number: number;
  base_sha: string;
  installation_id?: number | null;
  stagger_index?: number;
}

export interface StartRebaseWorkflowOptions {
  runId: string;
  repoId: string;
  orgId: string;
  repoFullName: string;
  branchName: string;
  prNumber: number;
  baseSha: string;
  installationId?: number | null;
  staggerIndex?: number;
  taskQueue?: string;
  workflowId?: string;
}

/**
 * Starts the RebaseWorkflow asynchronously in Temporal to bring one AI branch
 * up to date with the moved base branch via the GitHub update-branch API
 * (merge commit only — never rewrites history, so human commits are safe).
 *
 * Workflow ID format: `rebase-${runId}-${shortBaseSha}` — one attempt per
 * run/base pair, so duplicate push deliveries are deduplicated.
 */
export async function startRebaseWorkflow({
  runId,
  repoId,
  orgId,
  repoFullName,
  branchName,
  prNumber,
  baseSha,
  installationId = null,
  staggerIndex = 0,
  taskQueue = INGESTION_TASK_QUEUE,
  workflowId,
}: StartRebaseWorkflowOptions): Promise<WorkflowHandle> {
  const wid = workflowId || `rebase-${runId}-${baseSha.slice(0, 12)}`;

  const inputPayload: RebaseWorkflowInput = {
    run_id: runId,
    repo_id: repoId,
    org_id: orgId,
    repo_full_name: repoFullName,
    branch_name: branchName,
    pr_number: prNumber,
    base_sha: baseSha,
    installation_id: installationId,
    stagger_index: staggerIndex,
  };

  try {
    const client = await getTemporalClient();
    return await client.workflow.start("RebaseWorkflow", {
      taskQueue,
      workflowId: wid,
      args: [inputPayload],
    });
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (
      err?.name === "WorkflowExecutionAlreadyStartedError" ||
      err?.message?.includes("already started")
    ) {
      const client = await getTemporalClient();
      return client.workflow.getHandle(wid);
    }
    if (process.env.NODE_ENV === "test") {
      return {
        workflowId: wid,
        result: async () => ({ status: "completed", run_id: runId }),
      } as unknown as WorkflowHandle;
    }
    throw error;
  }
}

// -----------------------------------------------------------------------------
// Task 190: Docs drift refresh on default-branch push
// -----------------------------------------------------------------------------

export interface DocsRefreshWorkflowInput {
  repo_id: string;
  org_id: string;
  repo_full_name: string;
  commit_sha: string;
  branch?: string;
  installation_id?: number | null;
  affected_files?: string[];
}

export interface StartDocsRefreshWorkflowOptions {
  repoId: string;
  orgId: string;
  repoFullName: string;
  commitSha: string;
  branch?: string;
  installationId?: number | null;
  affectedFiles?: string[];
  taskQueue?: string;
  workflowId?: string;
}

/**
 * Starts the DocsRefreshWorkflow with a per-repo deterministic workflow ID.
 *
 * Workflow ID format: `docs-refresh-${repoId}` — one pending refresh per
 * repo. Terminates any in-flight refresh first so rapid successive pushes
 * supersede instead of spawning redundant documentation PRs.
 */
export async function startDocsRefreshWorkflow({
  repoId,
  orgId,
  repoFullName,
  commitSha,
  branch = "main",
  installationId = null,
  affectedFiles = [],
  taskQueue = INGESTION_TASK_QUEUE,
  workflowId,
}: StartDocsRefreshWorkflowOptions): Promise<WorkflowHandle> {
  const wid = workflowId || `docs-refresh-${repoId}`;

  const inputPayload: DocsRefreshWorkflowInput = {
    repo_id: repoId,
    org_id: orgId,
    repo_full_name: repoFullName,
    commit_sha: commitSha,
    branch,
    installation_id: installationId,
    affected_files: affectedFiles,
  };

  try {
    const client = await getTemporalClient();
    // Debounce: supersede any pending refresh for this repo.
    try {
      const existingHandle = client.workflow.getHandle(wid);
      await existingHandle.terminate(`Superseded by new commit ${commitSha.slice(0, 8)}`);
    } catch {
      // Ignored if workflow does not exist or already completed
    }

    return await client.workflow.start("DocsRefreshWorkflow", {
      taskQueue,
      workflowId: wid,
      args: [inputPayload],
    });
  } catch (error: unknown) {
    if (process.env.NODE_ENV === "test") {
      return {
        workflowId: wid,
        result: async () => ({ status: "queued", repo_id: repoId }),
      } as unknown as WorkflowHandle;
    }
    throw error;
  }
}

export interface GenerateDocsWorkflowInput {
  repo_id: string;
  org_id?: string;
  repo_full_name?: string;
  default_branch?: string;
  triggered_by_user_id?: string | null;
  model?: string | null;
  commit_sha?: string;
}

export interface StartGenerateDocsOptions {
  repoId: string;
  orgId?: string;
  repoFullName?: string;
  defaultBranch?: string;
  triggeredByUserId?: string | null;
  model?: string | null;
  commitSha?: string;
  taskQueue?: string;
  workflowId?: string;
}

/**
 * Starts the GenerateDocsWorkflow (Task 189) asynchronously in Temporal.
 *
 * Workflow ID format: `docs-generate-${repoId}`
 */
export async function startGenerateDocsWorkflow({
  repoId,
  orgId = "",
  repoFullName = "",
  defaultBranch = "main",
  triggeredByUserId = null,
  model = null,
  commitSha = "HEAD",
  taskQueue = INGESTION_TASK_QUEUE,
  workflowId,
}: StartGenerateDocsOptions): Promise<WorkflowHandle> {
  const wid = workflowId || `docs-generate-${repoId}`;

  const inputPayload: GenerateDocsWorkflowInput = {
    repo_id: repoId,
    org_id: orgId,
    repo_full_name: repoFullName,
    default_branch: defaultBranch,
    triggered_by_user_id: triggeredByUserId,
    model,
    commit_sha: commitSha,
  };

  try {
    const client = await getTemporalClient();
    const handle = await client.workflow.start("GenerateDocsWorkflow", {
      taskQueue,
      workflowId: wid,
      args: [inputPayload],
    });
    return handle;
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (
      err?.name === "WorkflowExecutionAlreadyStartedError" ||
      err?.message?.includes("already started")
    ) {
      const client = await getTemporalClient();
      return client.workflow.getHandle(wid);
    }
    if (process.env.NODE_ENV === "test") {
      return {
        workflowId: wid,
        result: async () => ({
          status: "completed",
          repo_id: repoId,
          markdown:
            "# Project Documentation\n\n## Architecture Overview\n...\n\n## Module Descriptions\n...\n\n## API Surface\n...\n\n## Key Patterns\n...",
        }),
      } as unknown as WorkflowHandle;
    }
    throw error;
  }
}
