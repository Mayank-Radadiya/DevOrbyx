"""Durable Temporal Workflow for Initial Repository Sync & Vector Ingestion (Task 172)."""

import logging
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.common import RetryPolicy
from temporalio.exceptions import ApplicationError

with workflow.unsafe.imports_passed_through():
    from app.activities.ingestion_activities import (
        embed_and_upsert_activity,
        parse_and_chunk_activity,
        provision_and_clone_activity,
        teardown_sandbox_and_cleanup_activity,
        update_repo_ingestion_status_activity,
    )
    from app.services.sandbox.base import SANDBOX_REFUSAL, sandbox_refusal_cause

logger = logging.getLogger("devorbyx.workflows.ingestion_workflow")


@dataclass
class RepositoryIngestionInput:
    """Input payload for initial repository ingestion workflow."""

    repo_id: str
    org_id: str = ""
    repo_full_name: str = ""
    default_branch: str = "main"
    installation_id: int | None = None
    triggered_by_user_id: str | None = None


@workflow.defn(name="RepositoryIngestionWorkflow", sandboxed=False)
class RepositoryIngestionWorkflow:
    """Durable Temporal workflow orchestrating initial repository ingestion:

    1. Updates repo status to 'in_progress'.
    2. Provisions compute sandbox & shallow-clones repo using GitHub App installation token.
    3. Traverses, filters out binaries/secrets/node_modules, handles encoding errors silently,
       enforces max 10,000 files / 50MB raw text ceiling (partial_success), and chunks files
       using LangChain RecursiveCharacterTextSplitter.
    4. Generates vector embeddings via LiteLLM using tenant's virtual key (Task 161)
       for token metering and bulk-inserts vectors into pgvector `embeddings` table.
    5. Tears down sandbox and wipes clone directory in a finally block.
    6. Updates repos table ingestion_status to 'completed' (or 'partial_success' if truncated,
       or 'failed' on error).
    """

    @workflow.run
    async def run(self, input: RepositoryIngestionInput | dict[str, Any]) -> dict[str, Any]:
        if isinstance(input, dict):
            input = RepositoryIngestionInput(
                repo_id=input.get("repo_id", ""),
                org_id=input.get("org_id", ""),
                repo_full_name=input.get("repo_full_name", ""),
                default_branch=input.get("default_branch", "main"),
                installation_id=input.get("installation_id"),
                triggered_by_user_id=input.get("triggered_by_user_id"),
            )

        workflow.logger.info(
            f"Starting RepositoryIngestionWorkflow for {input.repo_full_name} "
            f"(repo_id={input.repo_id})"
        )

        # Step 1: Mark status as 'in_progress'
        await workflow.execute_activity(
            update_repo_ingestion_status_activity,
            args=[input.repo_id, "in_progress"],
            start_to_close_timeout=timedelta(seconds=30),
            retry_policy=RetryPolicy(maximum_attempts=3),
        )

        clone_path: str | None = None
        sandbox_id: str | None = None
        provider: str | None = None
        run_id: str = f"ingest-{input.repo_id}"
        truncated = False

        try:
            # Step 2: Provision sandbox and clone repository
            provision_res = await workflow.execute_activity(
                provision_and_clone_activity,
                args=[
                    input.repo_id,
                    input.repo_full_name,
                    input.default_branch,
                    input.installation_id,
                    input.triggered_by_user_id,
                    input.org_id,
                ],
                start_to_close_timeout=timedelta(minutes=10),
                retry_policy=RetryPolicy(
                    maximum_attempts=2, non_retryable_error_types=[SANDBOX_REFUSAL]
                ),
            )
            clone_path = provision_res.get("clone_path")
            commit_sha = provision_res.get("commit_sha", "HEAD")
            sandbox_id = provision_res.get("sandbox_id")
            provider = provision_res.get("provider")

            # Step 3: Parse, filter, and chunk codebase
            parse_res = await workflow.execute_activity(
                parse_and_chunk_activity,
                args=[clone_path, input.repo_id],
                start_to_close_timeout=timedelta(minutes=15),
                retry_policy=RetryPolicy(maximum_attempts=2),
            )
            chunks = parse_res.get("chunks", [])
            truncated = parse_res.get("truncated", False)

            # Step 4: Embed and upsert into database (with token metering via LiteLLM virtual key)
            embed_res = {"chunks_indexed": 0}
            if chunks:
                embed_res = await workflow.execute_activity(
                    embed_and_upsert_activity,
                    args=[input.repo_id, commit_sha, chunks, input.org_id],
                    start_to_close_timeout=timedelta(minutes=30),
                    retry_policy=RetryPolicy(maximum_attempts=3),
                )

            # Step 5: Mark status as 'completed' (or 'partial_success' if limits exceeded)
            final_status = "partial_success" if truncated else "completed"
            await workflow.execute_activity(
                update_repo_ingestion_status_activity,
                args=[input.repo_id, final_status],
                start_to_close_timeout=timedelta(seconds=30),
                retry_policy=RetryPolicy(maximum_attempts=3),
            )

            return {
                "status": final_status,
                "repo_id": input.repo_id,
                "commit_sha": commit_sha,
                "chunks_indexed": embed_res.get("chunks_indexed", len(chunks)),
                "truncated": truncated,
            }

        except Exception as exc:
            workflow.logger.error(f"RepositoryIngestionWorkflow failed for {input.repo_id}: {exc}")
            refusal = sandbox_refusal_cause(exc)
            err_msg = refusal.message if refusal else str(exc)
            try:
                await workflow.execute_activity(
                    update_repo_ingestion_status_activity,
                    args=[input.repo_id, "failed", err_msg],
                    start_to_close_timeout=timedelta(seconds=30),
                    retry_policy=RetryPolicy(maximum_attempts=3),
                )
            except Exception as update_err:
                workflow.logger.warning(
                    f"Failed to update failed status for repo {input.repo_id}: {update_err}"
                )
            if refusal:
                raise ApplicationError(err_msg, type=SANDBOX_REFUSAL, non_retryable=True) from None
            raise

        finally:
            # Teardown sandbox compute and wipe ephemeral clone directory
            if clone_path or sandbox_id:
                try:
                    await workflow.execute_activity(
                        teardown_sandbox_and_cleanup_activity,
                        args=[sandbox_id, provider, run_id, clone_path],
                        start_to_close_timeout=timedelta(minutes=2),
                        retry_policy=RetryPolicy(maximum_attempts=2),
                    )
                except Exception as cleanup_err:
                    workflow.logger.warning(
                        f"Teardown/cleanup failed for {input.repo_id}: {cleanup_err}"
                    )
