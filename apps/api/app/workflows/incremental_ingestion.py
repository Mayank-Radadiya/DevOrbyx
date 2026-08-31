import logging
from dataclasses import dataclass, field
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.client import Client, WorkflowHandle
from temporalio.common import RetryPolicy, WorkflowIDReusePolicy
from temporalio.exceptions import WorkflowAlreadyStartedError

with workflow.unsafe.imports_passed_through():
    from app.activities.commit_summary import generate_commit_summary_activity
    from app.activities.incremental import (
        delete_file_embeddings_activity,
        fetch_specific_files_activity,
    )
    from app.activities.ingestion import (
        chunk_repo_activity,
        cleanup_clone_activity,
        embed_and_store_activity,
        emit_ingestion_event_activity,
        extract_and_embed_docs,
        sync_incremental_repo_config_activity,
    )
    from app.core.config import settings


logger = logging.getLogger("devorbyx.workflows.incremental_ingestion")


@dataclass
class IncrementalIngestInput:
    """Strongly typed input payload for incremental repository updates."""

    repo_id: str
    repo_full_name: str
    commit_sha: str = "HEAD"
    branch: str = "main"
    installation_id: int | None = None
    org_id: str = ""
    added_files: list[str] = field(default_factory=list)
    modified_files: list[str] = field(default_factory=list)
    removed_files: list[str] = field(default_factory=list)


async def _emit_event(event_type: str, summary_text: str, input: IncrementalIngestInput) -> None:
    """Task 56 — best-effort ingestion event into agent_event_logs (run-less row)."""
    try:
        await workflow.execute_activity(
            emit_ingestion_event_activity,
            args=[event_type, summary_text, input.org_id or None, input.repo_id],
            start_to_close_timeout=timedelta(seconds=30),
            retry_policy=RetryPolicy(maximum_attempts=3),
        )
    except Exception as exc:
        workflow.logger.warning("Failed to emit %s ingestion event: %s", event_type, exc)


@workflow.defn(name="IncrementalIngestWorkflow")
class IncrementalIngestWorkflow:
    """Durable Temporal workflow processing only the files touched by a push:

    1. Deletes stored embeddings for modified + removed files (deletion always
       precedes re-insertion: missing context is safer than duplicate,
       conflicting chunks if the workflow dies halfway).
    2. Fetches only the added/modified files (contents API, or a shallow clone
       fallback for large pushes).
    3. Re-uses the Task 56 chunking and embedding activities on that sparse
       directory.
    4. Guarantees cleanup of the temporary directory via try/finally.

    Non-code pushes (e.g. .md-only) yield zero chunks and skip embedding
    entirely without failing.
    """

    @workflow.run
    async def run(self, input: IncrementalIngestInput | dict[str, Any]) -> dict[str, Any]:
        if isinstance(input, dict):
            input = IncrementalIngestInput(
                repo_id=input.get("repo_id", ""),
                repo_full_name=input.get("repo_full_name", ""),
                commit_sha=input.get("commit_sha", "HEAD"),
                branch=input.get("branch", "main"),
                installation_id=input.get("installation_id"),
                added_files=input.get("added_files", []),
                modified_files=input.get("modified_files", []),
                removed_files=input.get("removed_files", []),
            )

        workflow.logger.info(
            f"Starting IncrementalIngestWorkflow for {input.repo_full_name} "
            f"(repo_id={input.repo_id}, commit={input.commit_sha[:8]}, "
            f"+{len(input.added_files)} ~{len(input.modified_files)} -{len(input.removed_files)})"
        )

        # Task 56: announce incremental index start on the agent event feed
        await _emit_event(
            "repo_incremental_index_started",
            f"Incremental update for {input.repo_full_name}: "
            f"+{len(input.added_files)} ~{len(input.modified_files)} "
            f"-{len(input.removed_files)} file(s)",
            input,
        )

        try:
            return await self._run_inner(input)
        except Exception as exc:
            # Task 56: announce the failure on the agent event feed before rethrow
            await _emit_event(
                "repo_incremental_index_failed",
                f"Incremental indexing failed for {input.repo_full_name}: {exc}"[:500],
                input,
            )
            raise

    async def _run_inner(self, input: IncrementalIngestInput) -> dict[str, Any]:
        """Steps 1-7 of the incremental pipeline (called from run())."""
        # Step 1: Modified files are deleted then re-indexed; removed files just deleted.
        files_to_delete = sorted({*input.modified_files, *input.removed_files})

        deleted_count = 0
        if files_to_delete:
            delete_res = await workflow.execute_activity(
                delete_file_embeddings_activity,
                args=[input.repo_id, files_to_delete],
                start_to_close_timeout=timedelta(minutes=2),
                retry_policy=RetryPolicy(maximum_attempts=3),
            )
            deleted_count = delete_res.get("deleted", 0)

        # Step 2: Files needing fresh chunks (added or modified).
        files_to_index = sorted({*input.added_files, *input.modified_files})
        if not files_to_index:
            workflow.logger.info(
                f"No files to index for repo {input.repo_id}; deletion-only push complete "
                f"({deleted_count} embedding row(s) removed)"
            )
            try:
                await workflow.execute_activity(
                    sync_incremental_repo_config_activity,
                    args=[
                        input.repo_id,
                        None,
                        input.branch,
                        "main",
                        None,
                        input.removed_files,
                    ],
                    start_to_close_timeout=timedelta(minutes=2),
                    retry_policy=RetryPolicy(maximum_attempts=3),
                )
            except Exception as sync_err:
                workflow.logger.warning("Failed to sync config on deletion: %s", sync_err)
            await _emit_event(
                "repo_incremental_index_completed",
                f"Incremental update for {input.repo_full_name} done "
                f"(deletion-only, {deleted_count} row(s) removed)",
                input,
            )
            return {
                "status": "completed",
                "repo_id": input.repo_id,
                "commit_sha": input.commit_sha,
                "deleted_count": deleted_count,
                "files_indexed": [],
                "chunks_count": 0,
                "embed_result": None,
            }

        fetch_res: dict[str, Any] | None = None
        try:
            # Step 3: Fetch only the specific changed files.
            workflow.logger.info(f"Fetching {len(files_to_index)} file(s) for repo {input.repo_id}")
            fetch_res = await workflow.execute_activity(
                fetch_specific_files_activity,
                args=[
                    input.repo_id,
                    input.repo_full_name,
                    input.branch,
                    input.installation_id,
                    files_to_index,
                ],
                start_to_close_timeout=timedelta(minutes=5),
                retry_policy=RetryPolicy(maximum_attempts=2),
            )
            sparse_path = fetch_res["path"]

            # Step 3b: Synchronize .devorbit.yml if modified on default branch
            try:
                await workflow.execute_activity(
                    sync_incremental_repo_config_activity,
                    args=[
                        input.repo_id,
                        sparse_path,
                        input.branch,
                        "main",
                        None,
                        input.removed_files,
                    ],
                    start_to_close_timeout=timedelta(minutes=2),
                    retry_policy=RetryPolicy(maximum_attempts=3),
                )
            except Exception as sync_err:
                workflow.logger.warning("Failed to sync incremental config: %s", sync_err)

            # Step 4: Chunk the sparse directory (re-used from Task 56).
            chunks = await workflow.execute_activity(
                chunk_repo_activity,
                args=[sparse_path],
                start_to_close_timeout=timedelta(minutes=10),
                heartbeat_timeout=timedelta(seconds=60),
                retry_policy=RetryPolicy(maximum_attempts=2),
            )

            embed_result: dict[str, Any] | None = None
            if not chunks:
                workflow.logger.info(
                    f"No chunkable code in {len(files_to_index)} fetched file(s); "
                    "skipping code embedding"
                )
            else:
                # Step 5: Embed and persist code chunks (re-used from Task 56).
                embed_result = await workflow.execute_activity(
                    embed_and_store_activity,
                    args=[input.repo_id, input.commit_sha, chunks, input.org_id],
                    start_to_close_timeout=timedelta(minutes=15),
                    heartbeat_timeout=timedelta(seconds=60),
                    retry_policy=RetryPolicy(
                        initial_interval=timedelta(seconds=2),
                        backoff_coefficient=2.0,
                        maximum_interval=timedelta(seconds=60),
                        maximum_attempts=5,
                    ),
                )

            # Step 6: Extract and embed documentation chunks from sparse directory if any
            doc_result = await workflow.execute_activity(
                extract_and_embed_docs,
                args=[
                    input.repo_id,
                    input.commit_sha,
                    sparse_path,
                    None,  # batch_size
                    None,  # model
                    None,  # pool
                    None,  # client
                    input.org_id,  # noqa: E501 — positional Temporal activity args
                ],
                start_to_close_timeout=timedelta(minutes=10),
                heartbeat_timeout=timedelta(seconds=60),
                retry_policy=RetryPolicy(
                    initial_interval=timedelta(seconds=2),
                    backoff_coefficient=2.0,
                    maximum_interval=timedelta(seconds=60),
                    maximum_attempts=5,
                ),
            )

            # Step 7: Generate AI commit summary for this commit/push
            try:
                await workflow.execute_activity(
                    generate_commit_summary_activity,
                    args=[input.repo_id, input.org_id, input.commit_sha],
                    start_to_close_timeout=timedelta(minutes=5),
                    retry_policy=RetryPolicy(maximum_attempts=2),
                )
            except Exception as summary_err:
                workflow.logger.warning(
                    "Failed to generate commit summary for repo %s commit %s: %s",
                    input.repo_id,
                    input.commit_sha,
                    summary_err,
                )

            # Task 56: announce successful incremental completion
            await _emit_event(
                "repo_incremental_index_completed",
                f"Incremental update for {input.repo_full_name} done: "
                f"{len(chunks)} chunk(s) re-indexed",
                input,
            )

            return {
                "status": "completed",
                "repo_id": input.repo_id,
                "commit_sha": input.commit_sha,
                "deleted_count": deleted_count,
                "fetch_method": fetch_res.get("method"),
                "files_missing": fetch_res.get("files_missing", []),
                "chunks_count": len(chunks),
                "embed_result": embed_result,
                "doc_result": doc_result,
            }

        finally:
            # Guaranteed cleanup: wipe the ephemeral directory after success or failure.
            if fetch_res and fetch_res.get("path"):
                try:
                    await workflow.execute_activity(
                        cleanup_clone_activity,
                        args=[fetch_res["path"], input.repo_id],
                        start_to_close_timeout=timedelta(minutes=2),
                        retry_policy=RetryPolicy(maximum_attempts=3),
                    )
                except Exception as clean_err:
                    workflow.logger.error(
                        f"Failed to cleanup sparse directory {fetch_res['path']}: {clean_err}"
                    )


async def start_incremental_ingestion(
    client: Client,
    repo_id: str,
    repo_full_name: str,
    commit_sha: str,
    branch: str = "main",
    installation_id: int | None = None,
    added_files: list[str] | None = None,
    modified_files: list[str] | None = None,
    removed_files: list[str] | None = None,
    workflow_id: str | None = None,
    task_queue: str | None = None,
) -> WorkflowHandle:
    """Dispatches an incremental ingestion workflow with a collision-safe ID.

    The ID embeds the commit SHA so rapid successive pushes never collide;
    duplicate starts for the same SHA return the existing handle.
    """
    wid = workflow_id or f"repo-incremental-{repo_id}-{commit_sha}"
    tq = task_queue or getattr(settings, "TEMPORAL_TASK_QUEUE", "devorbyx-ingestion-queue")

    input_payload = IncrementalIngestInput(
        repo_id=repo_id,
        repo_full_name=repo_full_name,
        commit_sha=commit_sha,
        branch=branch,
        installation_id=installation_id,
        added_files=added_files or [],
        modified_files=modified_files or [],
        removed_files=removed_files or [],
    )

    try:
        return await client.start_workflow(
            IncrementalIngestWorkflow.run,
            input_payload,
            id=wid,
            task_queue=tq,
            id_reuse_policy=WorkflowIDReusePolicy.ALLOW_DUPLICATE_FAILED_ONLY,
        )
    except WorkflowAlreadyStartedError:
        logger.info("Incremental workflow '%s' already active; returning existing handle.", wid)
        return client.get_workflow_handle(wid)
