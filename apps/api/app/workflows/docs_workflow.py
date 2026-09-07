"""Temporal workflow for automated documentation generation (Task 189)."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.client import Client, WorkflowHandle
from temporalio.common import RetryPolicy, WorkflowIDReusePolicy

with workflow.unsafe.imports_passed_through():
    from app.activities.docs_activities import (
        DEFAULT_DOCS_MODEL,
        retrieve_all_docs_context_activity,
        save_docs_activity,
        synthesize_docs_activity,
    )
    from app.core.config import settings

logger = logging.getLogger("devorbyx.workflows.docs")


@dataclass
class GenerateDocsInput:
    """Input payload for automated documentation generation workflow."""

    repo_id: str
    org_id: str = ""
    repo_full_name: str = ""
    default_branch: str = "main"
    triggered_by_user_id: str | None = None
    model: str | None = None
    commit_sha: str = "HEAD"


@workflow.defn(name="GenerateDocsWorkflow")
class GenerateDocsWorkflow:
    """Durable Temporal workflow orchestrating repository documentation generation:

    1. Executes targeted semantic RAG searches across architecture, modules, API surface,
       and patterns.
    2. Synthesizes retrieved Project Brain contexts via LiteLLM proxy into structured Markdown.
    3. Persists final Markdown documentation to Project Brain embeddings.
    4. Returns completed documentation string and metadata.
    """

    @workflow.run
    async def run(self, input: GenerateDocsInput | dict[str, Any]) -> dict[str, Any]:
        if isinstance(input, dict):
            input = GenerateDocsInput(
                repo_id=input.get("repo_id", ""),
                org_id=input.get("org_id", ""),
                repo_full_name=input.get("repo_full_name", ""),
                default_branch=input.get("default_branch", "main"),
                triggered_by_user_id=input.get("triggered_by_user_id"),
                model=input.get("model"),
                commit_sha=input.get("commit_sha", "HEAD"),
            )

        repo_name = input.repo_full_name or f"Repository {input.repo_id}"
        resolved_model = input.model or DEFAULT_DOCS_MODEL
        workflow.logger.info(
            "Starting GenerateDocsWorkflow for %s (repo_id=%s, model=%s)",
            repo_name,
            input.repo_id,
            resolved_model,
        )

        # Step 1: Targeted RAG context retrieval
        workflow.logger.info(f"Retrieving targeted Project Brain context for {input.repo_id}")
        contexts = await workflow.execute_activity(
            retrieve_all_docs_context_activity,
            args=[input.repo_id, input.org_id],
            start_to_close_timeout=timedelta(minutes=5),
            retry_policy=RetryPolicy(maximum_attempts=3),
        )

        # Step 2: LLM synthesis into structured Markdown
        workflow.logger.info(f"Synthesizing documentation with model {resolved_model}")
        markdown = await workflow.execute_activity(
            synthesize_docs_activity,
            args=[input.repo_id, contexts, input.org_id, repo_name, resolved_model],
            start_to_close_timeout=timedelta(minutes=5),
            retry_policy=RetryPolicy(maximum_attempts=3),
        )

        # Step 3: Persist generated documentation
        workflow.logger.info(f"Persisting documentation for repo {input.repo_id}")
        save_result = await workflow.execute_activity(
            save_docs_activity,
            args=[input.repo_id, markdown, input.org_id, input.commit_sha],
            start_to_close_timeout=timedelta(minutes=2),
            retry_policy=RetryPolicy(maximum_attempts=3),
        )

        workflow.logger.info(f"GenerateDocsWorkflow completed successfully for {input.repo_id}")
        return {
            "status": "completed",
            "repo_id": input.repo_id,
            "repo_full_name": repo_name,
            "markdown": markdown,
            "persisted_to_db": save_result.get("persisted_to_db", False),
            "char_count": len(markdown),
        }


async def start_generate_docs_workflow(
    client: Client,
    input_payload: GenerateDocsInput,
    task_queue: str | None = None,
) -> WorkflowHandle:
    """Helper to start GenerateDocsWorkflow with deterministic workflow ID."""
    wid = f"docs-generate-{input_payload.repo_id}"
    tq = task_queue or getattr(settings, "TEMPORAL_TASK_QUEUE", "devorbyx-ingestion-queue")
    return await client.start_workflow(
        GenerateDocsWorkflow.run,
        input_payload,
        id=wid,
        task_queue=tq,
        id_reuse_policy=WorkflowIDReusePolicy.ALLOW_DUPLICATE_FAILED_ONLY,
    )


__all__ = [
    "GenerateDocsInput",
    "GenerateDocsWorkflow",
    "start_generate_docs_workflow",
]
