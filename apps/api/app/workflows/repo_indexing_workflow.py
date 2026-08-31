"""Durable Temporal Workflows for Repository Vector Database Indexing (RAG) (Epic 25, Task 136).

Includes:
1. RepositoryIndexWorkflow: Full codebase chunking, embedding, and pgvector storage.
2. IncrementalIndexWorkflow: Push-driven incremental synchronization of changed files.
"""

import logging
from dataclasses import dataclass, field
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.client import Client, WorkflowHandle
from temporalio.common import RetryPolicy, WorkflowIDReusePolicy

with workflow.unsafe.imports_passed_through():
    from app.activities.embedding_activities import (
        chunk_codebase_activity,
        cleanup_clone_directory_activity,
        clear_repo_code_embeddings_activity,
        delete_code_embeddings_for_files_activity,
        embed_and_upsert_activity,
        fetch_and_filter_activity,
        fetch_and_filter_specific_files_activity,
    )
    from app.activities.ingestion import (
        sync_incremental_repo_config_activity,
        sync_repo_config_activity,
        update_repo_status,
    )
    from app.core.config import settings

logger = logging.getLogger("devorbyx.workflows.repo_indexing")


@dataclass
class RepoIndexingInput:
    """Input payload for full repository indexing workflow."""

    repo_id: str
    org_id: str = ""
    repo_full_name: str = ""
    default_branch: str = "main"
    installation_id: int | None = None
    triggered_by_user_id: str | None = None


@workflow.defn(name="RepositoryIndexWorkflow")
class RepositoryIndexWorkflow:
    """Durable Temporal workflow orchestrating complete repository codebase indexing:

    1. Updates repository status to 'indexing'.
    2. Fetches and filters repo (excluding binaries, node_modules, gitignore, secrets).
    3. Clears existing embeddings for this repository in code_embeddings table.
    4. Splits code into language-aware semantic chunks.
    5. Generates embeddings in batches (text-embedding-3-small) and upserts to code_embeddings.
    6. Updates repository status to 'ready'.
    7. Guarantees temporary clone directory is wiped via a try/finally block.
    """

    @workflow.run
    async def run(self, input: RepoIndexingInput | dict[str, Any]) -> dict[str, Any]:
        if isinstance(input, dict):
            input = RepoIndexingInput(
                repo_id=input.get("repo_id", ""),
                org_id=input.get("org_id", ""),
                repo_full_name=input.get("repo_full_name", ""),
                default_branch=input.get("default_branch", "main"),
                installation_id=input.get("installation_id"),
                triggered_by_user_id=input.get("triggered_by_user_id"),
            )

        workflow.logger.info(
            f"Starting RepositoryIndexWorkflow for {input.repo_full_name} (repo_id={input.repo_id})"
        )

        # Step 1: Update status to 'indexing'
        await workflow.execute_activity(
            update_repo_status,
            args=[input.repo_id, "indexing"],
            start_to_close_timeout=timedelta(seconds=30),
            retry_policy=RetryPolicy(maximum_attempts=3),
        )

        clone_path: str | None = None
        commit_sha: str = "HEAD"

        try:
            # Step 2: Fetch and filter repository
            workflow.logger.info(f"Executing fetch_and_filter_activity for {input.repo_full_name}")
            fetch_res = await workflow.execute_activity(
                fetch_and_filter_activity,
                args=[
                    input.repo_id,
                    input.repo_full_name,
                    input.default_branch,
                    input.installation_id,
                ],
                start_to_close_timeout=timedelta(minutes=10),
                heartbeat_timeout=timedelta(seconds=60),
                retry_policy=RetryPolicy(maximum_attempts=2),
            )

            clone_path = fetch_res["clone_path"]
            commit_sha = fetch_res.get("commit_sha", "HEAD")
            eligible_files = fetch_res.get("eligible_files", [])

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

            # Step 3: Clear existing code embeddings for full re-index
            workflow.logger.info(f"Clearing old code embeddings for repo {input.repo_id}")
            await workflow.execute_activity(
                clear_repo_code_embeddings_activity,
                args=[input.repo_id],
                start_to_close_timeout=timedelta(minutes=2),
                retry_policy=RetryPolicy(maximum_attempts=3),
            )

            # Step 4: Chunk codebase
            workflow.logger.info(f"Chunking {len(eligible_files)} files")
            chunks = await workflow.execute_activity(
                chunk_codebase_activity,
                args=[clone_path, eligible_files],
                start_to_close_timeout=timedelta(minutes=15),
                heartbeat_timeout=timedelta(seconds=60),
                retry_policy=RetryPolicy(maximum_attempts=2),
            )
            workflow.logger.info(f"Generated {len(chunks)} code chunks for {input.repo_full_name}")

            # Step 5: Embed and upsert chunks
            embed_res = {"chunks_indexed": 0, "batches_processed": 0}
            if chunks:
                workflow.logger.info(f"Embedding {len(chunks)} chunks")
                embed_res = await workflow.execute_activity(
                    embed_and_upsert_activity,
                    args=[input.repo_id, commit_sha, chunks, input.org_id],
                    start_to_close_timeout=timedelta(minutes=20),
                    heartbeat_timeout=timedelta(seconds=60),
                    retry_policy=RetryPolicy(maximum_attempts=3),
                )

            # Step 6: Mark repository as 'ready'
            await workflow.execute_activity(
                update_repo_status,
                args=[input.repo_id, "ready"],
                start_to_close_timeout=timedelta(seconds=30),
                retry_policy=RetryPolicy(maximum_attempts=3),
            )

            return {
                "status": "completed",
                "repo_id": input.repo_id,
                "commit_sha": commit_sha,
                "files_indexed": len(eligible_files),
                "chunks_indexed": embed_res.get("chunks_indexed", 0),
                "batches_processed": embed_res.get("batches_processed", 0),
            }

        except Exception as exc:
            workflow.logger.error(f"RepositoryIndexWorkflow failed for {input.repo_id}: {exc}")
            try:
                await workflow.execute_activity(
                    update_repo_status,
                    args=[input.repo_id, "error", str(exc)],
                    start_to_close_timeout=timedelta(seconds=30),
                    retry_policy=RetryPolicy(maximum_attempts=3),
                )
            except Exception as update_exc:
                msg = f"Failed to update error status for repo {input.repo_id}: {update_exc}"
                workflow.logger.warning(msg)
            raise exc

        finally:
            if clone_path:
                try:
                    await workflow.execute_activity(
                        cleanup_clone_directory_activity,
                        args=[clone_path],
                        start_to_close_timeout=timedelta(seconds=60),
                        retry_policy=RetryPolicy(maximum_attempts=2),
                    )
                except Exception as cleanup_exc:
                    workflow.logger.warning(f"Failed to cleanup clone {clone_path}: {cleanup_exc}")


# Workflow alias for compatibility
RepoIndexingWorkflow = RepositoryIndexWorkflow


@dataclass
class IncrementalIndexInput:
    """Input payload for incremental repository indexing workflow."""

    repo_id: str
    repo_full_name: str
    commit_sha: str = "HEAD"
    branch: str = "main"
    installation_id: int | None = None
    org_id: str = ""
    added_files: list[str] = field(default_factory=list)
    modified_files: list[str] = field(default_factory=list)
    removed_files: list[str] = field(default_factory=list)


@workflow.defn(name="IncrementalIndexWorkflow")
class IncrementalIndexWorkflow:
    """Durable Temporal workflow synchronizing vector embeddings on push events:

    1. Deletes existing chunks in code_embeddings for modified and removed files.
    2. Fetches only added/modified files and excludes secrets.
    3. Chunks the new files.
    4. Generates embeddings and upserts new chunks into code_embeddings.
    5. Cleans up temporary directories.
    """

    @workflow.run
    async def run(self, input: IncrementalIndexInput | dict[str, Any]) -> dict[str, Any]:
        if isinstance(input, dict):
            input = IncrementalIndexInput(
                repo_id=input.get("repo_id", ""),
                repo_full_name=input.get("repo_full_name", ""),
                commit_sha=input.get("commit_sha", "HEAD"),
                branch=input.get("branch", "main"),
                installation_id=input.get("installation_id"),
                org_id=input.get("org_id", ""),
                added_files=input.get("added_files", []),
                modified_files=input.get("modified_files", []),
                removed_files=input.get("removed_files", []),
            )

        workflow.logger.info(
            f"Starting IncrementalIndexWorkflow for {input.repo_full_name} "
            f"(repo_id={input.repo_id}, commit={input.commit_sha[:8]}, "
            f"+{len(input.added_files)} ~{len(input.modified_files)} -{len(input.removed_files)})"
        )

        # Step 1: Delete embeddings for modified and removed files
        files_to_delete = sorted({*input.modified_files, *input.removed_files})
        deleted_count = 0
        if files_to_delete:
            delete_res = await workflow.execute_activity(
                delete_code_embeddings_for_files_activity,
                args=[input.repo_id, files_to_delete],
                start_to_close_timeout=timedelta(minutes=2),
                retry_policy=RetryPolicy(maximum_attempts=3),
            )
            deleted_count = delete_res.get("deleted", 0)

        # Step 2: Ingest added and modified files
        files_to_index = sorted({*input.added_files, *input.modified_files})
        if not files_to_index:
            msg = f"No files to index for repo {input.repo_id}; deletion-only ({deleted_count})"
            workflow.logger.info(msg)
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
            return {
                "status": "completed",
                "repo_id": input.repo_id,
                "commit_sha": input.commit_sha,
                "chunks_deleted": deleted_count,
                "chunks_indexed": 0,
            }

        clone_path: str | None = None
        chunks_indexed = 0

        try:
            fetch_res = await workflow.execute_activity(
                fetch_and_filter_specific_files_activity,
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

            clone_path = fetch_res.get("clone_path")
            eligible_files = fetch_res.get("eligible_files", [])

            # Step 2b: Synchronize .devorbit.yml if modified on default branch
            if clone_path:
                try:
                    await workflow.execute_activity(
                        sync_incremental_repo_config_activity,
                        args=[
                            input.repo_id,
                            clone_path,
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

            if clone_path and eligible_files:
                chunks = await workflow.execute_activity(
                    chunk_codebase_activity,
                    args=[clone_path, eligible_files],
                    start_to_close_timeout=timedelta(minutes=10),
                    heartbeat_timeout=timedelta(seconds=60),
                    retry_policy=RetryPolicy(maximum_attempts=2),
                )

                if chunks:
                    embed_res = await workflow.execute_activity(
                        embed_and_upsert_activity,
                        args=[input.repo_id, input.commit_sha, chunks, input.org_id],
                        start_to_close_timeout=timedelta(minutes=15),
                        heartbeat_timeout=timedelta(seconds=60),
                        retry_policy=RetryPolicy(maximum_attempts=3),
                    )
                    chunks_indexed = embed_res.get("chunks_indexed", 0)

            return {
                "status": "completed",
                "repo_id": input.repo_id,
                "commit_sha": input.commit_sha,
                "chunks_deleted": deleted_count,
                "chunks_indexed": chunks_indexed,
                "files_indexed": len(eligible_files) if clone_path else 0,
            }

        finally:
            if clone_path:
                try:
                    await workflow.execute_activity(
                        cleanup_clone_directory_activity,
                        args=[clone_path],
                        start_to_close_timeout=timedelta(seconds=60),
                        retry_policy=RetryPolicy(maximum_attempts=2),
                    )
                except Exception as cleanup_exc:
                    workflow.logger.warning(f"Failed to cleanup clone directory: {cleanup_exc}")


async def start_repository_indexing(
    client: Client,
    input_payload: RepoIndexingInput,
    task_queue: str | None = None,
) -> WorkflowHandle:
    """Helper to start RepositoryIndexWorkflow with deterministic workflow ID."""
    wid = f"repo-index-{input_payload.repo_id}"
    tq = task_queue or getattr(settings, "TEMPORAL_TASK_QUEUE", "devorbyx-ingestion-queue")
    return await client.start_workflow(
        RepositoryIndexWorkflow.run,
        input_payload,
        id=wid,
        task_queue=tq,
        id_reuse_policy=WorkflowIDReusePolicy.ALLOW_DUPLICATE_FAILED_ONLY,
    )


async def start_incremental_indexing(
    client: Client,
    input_payload: IncrementalIndexInput,
    task_queue: str | None = None,
) -> WorkflowHandle:
    """Helper to start IncrementalIndexWorkflow with deterministic workflow ID."""
    wid = f"repo-incremental-{input_payload.repo_id}-{input_payload.commit_sha}"
    tq = task_queue or getattr(settings, "TEMPORAL_TASK_QUEUE", "devorbyx-ingestion-queue")
    return await client.start_workflow(
        IncrementalIndexWorkflow.run,
        input_payload,
        id=wid,
        task_queue=tq,
        id_reuse_policy=WorkflowIDReusePolicy.ALLOW_DUPLICATE_FAILED_ONLY,
    )
