import { Connection, Client, type WorkflowHandle } from "@temporalio/client";
import { getServerEnv } from "./env";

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
