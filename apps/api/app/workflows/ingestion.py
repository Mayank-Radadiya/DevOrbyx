import logging
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.client import Client, WorkflowHandle
from temporalio.common import RetryPolicy, WorkflowIDReusePolicy
from temporalio.exceptions import WorkflowAlreadyStartedError

# Safely import activity definitions for workflow type hinting and execution
with workflow.unsafe.imports_passed_through():
    from app.activities.commit_summary import generate_commit_summary_activity
    from app.activities.ingestion import (
        chunk_repo_activity,
        cleanup_clone_activity,
        clear_repo_embeddings_activity,
        clone_repo_activity,
        embed_and_store_activity,
        embed_project_artifacts_activity,
        emit_ingestion_event_activity,
        extract_and_embed_docs,
        sync_repo_config_activity,
        update_repo_status,
    )
    from app.activities.notifications import send_in_app_notification_activity
    from app.core.config import settings

logger = logging.getLogger("devorbyx.workflows.ingestion")


@dataclass
class RepoIngestionInput:
    """Strongly typed input payload for the repository ingestion workflow."""

    repo_id: str
    org_id: str
    repo_full_name: str
    default_branch: str = "main"
    installation_id: int | None = None
    triggered_by_user_id: str | None = None


async def _emit_event(event_type: str, summary_text: str, input: RepoIngestionInput) -> None:
    """Task 56 — best-effort ingestion event into agent_event_logs (run-less row)."""
    try:
        await workflow.execute_activity(
            emit_ingestion_event_activity,
            args=[event_type, summary_text, input.org_id, input.repo_id],
            start_to_close_timeout=timedelta(seconds=30),
            retry_policy=RetryPolicy(maximum_attempts=3),
        )
    except Exception as exc:
        workflow.logger.warning("Failed to emit %s ingestion event: %s", event_type, exc)


@workflow.defn(name="RepoIngestionWorkflow")
class RepoIngestionWorkflow:
    """Durable Temporal workflow orchestrating complete repository ingestion:

    1. Updates repository status to 'indexing'.
    2. Shallow clones repo into an isolated directory.
    3. Traverses and extracts semantic AST code chunks via Tree-sitter.
    4. Generates dense vector embeddings via LiteLLM and stores in pgvector.
    5. Extracts documentation & convention sections and persists doc embeddings.
    6. Updates repository status to 'ready' (or 'error' on any failure).
    7. Guarantees temporary clone directory is wiped via a try/finally block.
    """

    @workflow.run
    async def run(self, input: RepoIngestionInput) -> dict[str, Any]:
        workflow.logger.info(
            f"Starting RepoIngestionWorkflow for {input.repo_full_name} (repo_id={input.repo_id})"
        )

        # Step 1: Mark repository state as 'indexing'
        await workflow.execute_activity(
            update_repo_status,
            args=[input.repo_id, "indexing"],
            start_to_close_timeout=timedelta(seconds=30),
            retry_policy=RetryPolicy(maximum_attempts=3),
        )

        # Task 56: announce ingestion start on the agent event feed
        await _emit_event(
            "repo_ingestion_started",
            f"Indexing {input.repo_full_name} (branch '{input.default_branch}')",
            input,
        )

        clone_path: str | None = None
        commit_sha: str = ""

        try:
            # Step 2: Shallow clone repository
            workflow.logger.info(
                f"Executing clone_repo_activity for {input.repo_full_name} ({input.default_branch})"
            )
            clone_res = await workflow.execute_activity(
                clone_repo_activity,
                args=[
                    input.repo_id,
                    input.repo_full_name,
                    input.default_branch,
                    input.installation_id,
                ],
                start_to_close_timeout=timedelta(minutes=5),
                retry_policy=RetryPolicy(maximum_attempts=2),
            )
            clone_path = clone_res["clone_path"]
            commit_sha = clone_res.get("commit_sha", "")

            # Step 2b: Synchronize .devorbit.yml configuration into database cache
            try:
                await workflow.execute_activity(
                    sync_repo_config_activity,
                    args=[
                        input.repo_id,
                        clone_path,
                        input.org_id,
                        input.triggered_by_user_id,
                        input.default_branch,
                    ],
                    start_to_close_timeout=timedelta(minutes=2),
                    retry_policy=RetryPolicy(maximum_attempts=3),
                )
            except Exception as sync_err:
                workflow.logger.warning(
                    "Failed to synchronize .devorbit.yml config for repo %s: %s",
                    input.repo_id,
                    sync_err,
                )

            # Step 3: Run Tree-sitter code chunking
            workflow.logger.info(f"Executing chunk_repo_activity on {clone_path}")
            chunks = await workflow.execute_activity(
                chunk_repo_activity,
                args=[clone_path],
                start_to_close_timeout=timedelta(minutes=10),
                heartbeat_timeout=timedelta(seconds=60),
                retry_policy=RetryPolicy(maximum_attempts=2),
            )
            workflow.logger.info(f"Extracted {len(chunks)} code chunks")

            # Step 3b: Clear stale embeddings so re-index never duplicates vectors.
            # Placed after clone+chunk succeed: an early failure keeps the previous
            # index intact and chat-capable.
            await workflow.execute_activity(
                clear_repo_embeddings_activity,
                args=[input.repo_id],
                start_to_close_timeout=timedelta(minutes=2),
                retry_policy=RetryPolicy(maximum_attempts=3),
            )

            # Step 4: Generate embeddings and persist code chunks to pgvector
            workflow.logger.info(f"Executing embed_and_store_activity for {len(chunks)} chunks")
            embed_res = await workflow.execute_activity(
                embed_and_store_activity,
                args=[input.repo_id, commit_sha, chunks, input.org_id],
                start_to_close_timeout=timedelta(minutes=15),
                heartbeat_timeout=timedelta(seconds=60),
                retry_policy=RetryPolicy(
                    initial_interval=timedelta(seconds=2),
                    backoff_coefficient=2.0,
                    maximum_interval=timedelta(seconds=60),
                    maximum_attempts=5,
                ),
            )

            # Step 5: Extract documentation & conventions and persist doc embeddings
            workflow.logger.info(f"Executing extract_and_embed_docs on {clone_path}")
            doc_res = await workflow.execute_activity(
                extract_and_embed_docs,
                args=[input.repo_id, commit_sha, clone_path, None, None, None, None, input.org_id],
                start_to_close_timeout=timedelta(minutes=10),
                heartbeat_timeout=timedelta(seconds=60),
                retry_policy=RetryPolicy(
                    initial_interval=timedelta(seconds=2),
                    backoff_coefficient=2.0,
                    maximum_interval=timedelta(seconds=60),
                    maximum_attempts=5,
                ),
            )
            workflow.logger.info(
                "Persisted %d doc embeddings across %d files",
                doc_res.get("embeddings_stored", 0),
                doc_res.get("doc_files_indexed", 0),
            )

            # Step 5b: Task 58 — index issues, PRs, and commit messages.
            # Failures here are real ingestion gaps, so they propagate to the
            # standard error path (status='error', failed event).
            workflow.logger.info(f"Indexing project artifacts for {input.repo_full_name}")
            artifact_result = await workflow.execute_activity(
                embed_project_artifacts_activity,
                args=[input.repo_id, input.repo_full_name, input.installation_id, commit_sha],
                start_to_close_timeout=timedelta(minutes=10),
                heartbeat_timeout=timedelta(seconds=60),
                retry_policy=RetryPolicy(
                    initial_interval=timedelta(seconds=2),
                    backoff_coefficient=2.0,
                    maximum_interval=timedelta(seconds=60),
                    maximum_attempts=5,
                ),
            )

            # Step 6: Generate AI commit summary for initial ingested commit
            if commit_sha:
                try:
                    await workflow.execute_activity(
                        generate_commit_summary_activity,
                        args=[input.repo_id, input.org_id, commit_sha],
                        start_to_close_timeout=timedelta(minutes=5),
                        retry_policy=RetryPolicy(maximum_attempts=2),
                    )
                except Exception as summary_err:
                    workflow.logger.warning(
                        "Failed to generate commit summary for repo %s commit %s: %s",
                        input.repo_id,
                        commit_sha,
                        summary_err,
                    )

            # Step 7: On success, transition status to 'ready'
            workflow.logger.info(f"Marking repo {input.repo_id} ready")
            await workflow.execute_activity(
                update_repo_status,
                args=[input.repo_id, "ready"],
                start_to_close_timeout=timedelta(seconds=30),
                retry_policy=RetryPolicy(maximum_attempts=3),
            )

            # Step 8: Notify the triggering user that ingestion completed.
            # Best-effort: a notification failure must never fail the ingestion.
            try:
                await workflow.execute_activity(
                    send_in_app_notification_activity,
                    args=[
                        {
                            "user_id": input.triggered_by_user_id,
                            "org_id": input.org_id,
                            "type": "success",
                            "title": "Repository indexed",
                            "message": (
                                f"{input.repo_full_name} finished embedding on "
                                f"branch '{input.default_branch}' and is ready for chat."
                            ),
                            "action_url": f"/repos/{input.repo_id}",
                        }
                    ],
                    start_to_close_timeout=timedelta(seconds=30),
                    retry_policy=RetryPolicy(maximum_attempts=3),
                )
            except Exception as notify_err:
                workflow.logger.warning(
                    "Failed to send completion notification for repo %s: %s",
                    input.repo_id,
                    notify_err,
                )

            # Task 56: announce successful completion on the agent event feed
            await _emit_event(
                "repo_ingestion_completed",
                f"Indexed {input.repo_full_name}: {len(chunks)} code chunk(s), "
                f"{embed_res.get('embeddings_stored', 0)} embedding(s)",
                input,
            )

            return {
                "status": "ready",
                "repo_id": input.repo_id,
                "commit_sha": commit_sha,
                "chunks_count": len(chunks),
                "embed_result": embed_res,
                "doc_result": doc_res,
                "artifact_result": artifact_result,
            }

        except Exception as exc:
            error_detail = str(getattr(exc, "cause", None) or getattr(exc, "__cause", None) or exc)
            workflow.logger.error(
                f"RepoIngestionWorkflow failed for repo {input.repo_id}: {error_detail}"
            )
            # Catch error, transition status to 'error', and rethrow
            try:
                await workflow.execute_activity(
                    update_repo_status,
                    args=[input.repo_id, "error", error_detail],
                    start_to_close_timeout=timedelta(seconds=30),
                    retry_policy=RetryPolicy(maximum_attempts=3),
                )
            except Exception as update_err:
                workflow.logger.error(
                    f"Failed to record error status for repo {input.repo_id}: {update_err}"
                )
            # Task 56: announce the failure on the agent event feed before rethrow
            await _emit_event(
                "repo_ingestion_failed",
                f"Ingestion failed for {input.repo_full_name}: {error_detail}"[:500],
                input,
            )
            raise

        finally:
            # Guaranteed cleanup: Wipe cloned files from worker disk
            if clone_path:
                try:
                    workflow.logger.info(f"Cleaning up clone directory {clone_path}")
                    await workflow.execute_activity(
                        cleanup_clone_activity,
                        args=[clone_path, input.repo_id],
                        start_to_close_timeout=timedelta(minutes=2),
                        retry_policy=RetryPolicy(maximum_attempts=3),
                    )
                except Exception as clean_err:
                    workflow.logger.error(
                        f"Failed to cleanup clone directory {clone_path}: {clean_err}"
                    )


async def start_repo_ingestion(
    client: Client,
    repo_id: str,
    org_id: str,
    repo_full_name: str,
    default_branch: str = "main",
    installation_id: int | None = None,
    triggered_by_user_id: str | None = None,
    workflow_id: str | None = None,
    task_queue: str | None = None,
    execution_timeout: timedelta | None = timedelta(hours=1),
    id_reuse_policy: WorkflowIDReusePolicy = WorkflowIDReusePolicy.ALLOW_DUPLICATE_FAILED_ONLY,
) -> WorkflowHandle:
    """Dispatches the repository ingestion workflow asynchronously with deduplication.

    Args:
        client: Connected Temporal client instance.
        repo_id: Internal UUID string of the repository.
        org_id: Internal UUID string of the owning organization.
        repo_full_name: Full GitHub repository name ('owner/repo').
        default_branch: Primary git branch to clone and index.
        installation_id: Optional GitHub App installation ID.
        workflow_id: Optional deterministic workflow identifier.
        task_queue: Target Temporal task queue name.
        execution_timeout: Maximum total workflow run duration.
        id_reuse_policy: Policy governing workflow ID reuse.

    Returns:
        WorkflowHandle for monitoring or querying the running ingestion workflow.
    """
    wid = workflow_id or f"repo-ingest-{repo_id}"
    tq = task_queue or getattr(settings, "TEMPORAL_TASK_QUEUE", "devorbyx-ingestion-queue")

    input_payload = RepoIngestionInput(
        repo_id=repo_id,
        org_id=org_id,
        repo_full_name=repo_full_name,
        default_branch=default_branch,
        installation_id=installation_id,
        triggered_by_user_id=triggered_by_user_id,
    )

    try:
        handle = await client.start_workflow(
            RepoIngestionWorkflow.run,
            input_payload,
            id=wid,
            task_queue=tq,
            execution_timeout=execution_timeout,
            id_reuse_policy=id_reuse_policy,
        )
        return handle
    except WorkflowAlreadyStartedError:
        logger.info(
            "Ingestion workflow '%s' is already active; returning existing workflow handle.", wid
        )
        return client.get_workflow_handle(wid)
