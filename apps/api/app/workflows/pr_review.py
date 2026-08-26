import logging
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.client import Client, WorkflowExecutionStatus, WorkflowHandle
from temporalio.common import RetryPolicy, WorkflowIDReusePolicy
from temporalio.exceptions import WorkflowAlreadyStartedError

with workflow.unsafe.imports_passed_through():
    from app.activities.pr_review import (
        fetch_pr_diff_activity,
        generate_ai_review_activity,
        publish_pr_review_activity,
    )
    from app.core.config import settings

logger = logging.getLogger("devorbyx.workflows.pr_review")


@dataclass
class PRReviewWorkflowInput:
    """Strongly typed input payload for the Pull Request AI review workflow."""

    repo_id: str
    org_id: str
    pr_number: int
    head_sha: str
    repo_full_name: str
    pr_title: str = ""
    pr_body: str = ""
    base_ref: str = "main"
    head_ref: str = "unknown"
    installation_id: int | None = None


@workflow.defn(name="PRReviewWorkflow")
class PRReviewWorkflow:
    """Durable Temporal workflow orchestrating automated AI code review on pull requests:

    1. Fetches raw PR diff from GitHub API using the App installation token.
    2. Sanitizes lockfiles and binaries, capping tokens at 30,000.
    3. Assembles Project Brain context (active org/repo guardrails + pgvector RAG chunks).
    4. Invokes LiteLLM proxy with structured JSON output enforcement.
    5. Publishes review summary, inline comments, and approval state back to GitHub.
    """

    @workflow.run
    async def run(self, input: PRReviewWorkflowInput | dict[str, Any]) -> dict[str, Any]:
        if isinstance(input, dict):
            input = PRReviewWorkflowInput(
                repo_id=input.get("repo_id", ""),
                org_id=input.get("org_id", ""),
                pr_number=int(input.get("pr_number", 0)),
                head_sha=input.get("head_sha", "HEAD"),
                repo_full_name=input.get("repo_full_name", ""),
                pr_title=input.get("pr_title", ""),
                pr_body=input.get("pr_body", ""),
                base_ref=input.get("base_ref", "main"),
                head_ref=input.get("head_ref", "unknown"),
                installation_id=input.get("installation_id"),
            )

        workflow.logger.info(
            f"Starting PRReviewWorkflow for {input.repo_full_name} PR #{input.pr_number} "
            f"(repo_id={input.repo_id}, sha={input.head_sha[:8]})"
        )

        # Step 1: Fetch and sanitize the PR unified diff from GitHub
        diff_res = await workflow.execute_activity(
            fetch_pr_diff_activity,
            args=[
                input.repo_id,
                input.repo_full_name,
                input.pr_number,
                input.installation_id,
            ],
            start_to_close_timeout=timedelta(minutes=5),
            retry_policy=RetryPolicy(maximum_attempts=2),
        )

        diff_len = len(diff_res.get("diff", ""))
        is_trunc = diff_res.get("is_truncated", False)
        workflow.logger.info(
            f"PR #{input.pr_number} diff prepared: {diff_res.get('total_files', 0)} files, "
            f"{diff_len} chars (truncated: {is_trunc})"
        )

        # Step 2: Generate AI code review with Context Assembler & LiteLLM
        review_res = await workflow.execute_activity(
            generate_ai_review_activity,
            args=[
                input.repo_id,
                input.org_id,
                input.pr_number,
                input.pr_title,
                input.pr_body,
                diff_res.get("diff", ""),
                diff_res.get("is_truncated", False),
            ],
            start_to_close_timeout=timedelta(minutes=10),
            retry_policy=RetryPolicy(
                initial_interval=timedelta(seconds=2),
                backoff_coefficient=2.0,
                maximum_interval=timedelta(seconds=60),
                maximum_attempts=3,
            ),
        )

        workflow.logger.info(
            f"PR #{input.pr_number} AI review completed with status: "
            f"{review_res.get('approval_status')}"
        )

        # Step 3: Publish review verdict, comments, and summary back to GitHub
        publish_res = await workflow.execute_activity(
            publish_pr_review_activity,
            args=[
                input.repo_id,
                input.org_id,
                input.pr_number,
                input.head_sha,
                input.repo_full_name,
                review_res.get("summary", ""),
                review_res.get("inline_comments", []),
                review_res.get("approval_status", "COMMENT"),
                input.installation_id,
                review_res.get("guardrail_violations", []),
                review_res.get("what_changed", ""),
                review_res.get("why", ""),
                review_res.get("impact", ""),
            ],
            start_to_close_timeout=timedelta(minutes=2),
            retry_policy=RetryPolicy(
                initial_interval=timedelta(seconds=2),
                backoff_coefficient=2.0,
                maximum_interval=timedelta(seconds=30),
                maximum_attempts=3,
            ),
        )

        workflow.logger.info(f"PR #{input.pr_number} review published back to GitHub successfully.")

        return {
            "status": "completed",
            "repo_id": input.repo_id,
            "org_id": input.org_id,
            "pr_number": input.pr_number,
            "head_sha": input.head_sha,
            "review": review_res,
            "publish": publish_res,
            "is_truncated": diff_res.get("is_truncated", False),
        }


async def start_pr_review_workflow(
    client: Client,
    repo_id: str,
    org_id: str,
    pr_number: int,
    head_sha: str,
    repo_full_name: str,
    pr_title: str = "",
    pr_body: str = "",
    base_ref: str = "main",
    head_ref: str = "unknown",
    installation_id: int | None = None,
    workflow_id: str | None = None,
    task_queue: str | None = None,
) -> WorkflowHandle:
    """Dispatches a PR review workflow.

    Enforces runaway cost prevention: If a review workflow for this specific PR is already
    running (due to rapid successive pushes), the in-flight run is terminated/cancelled
    so that only the latest commit SHA is reviewed.
    """
    wid = workflow_id or f"pr-review-{repo_id}-{pr_number}"
    tq = task_queue or getattr(settings, "TEMPORAL_TASK_QUEUE", "devorbyx-ingestion-queue")

    input_payload = PRReviewWorkflowInput(
        repo_id=repo_id,
        org_id=org_id,
        pr_number=pr_number,
        head_sha=head_sha,
        repo_full_name=repo_full_name,
        pr_title=pr_title,
        pr_body=pr_body,
        base_ref=base_ref,
        head_ref=head_ref,
        installation_id=installation_id,
    )

    # Terminate any running workflow for this PR to prevent concurrent LLM costs
    try:
        existing_handle = client.get_workflow_handle(wid)
        desc = await existing_handle.describe()
        if desc.status == WorkflowExecutionStatus.RUNNING:
            logger.info(
                "Terminating running PRReviewWorkflow '%s' (PR #%d) due to new commit %s",
                wid,
                pr_number,
                head_sha[:8],
            )
            await existing_handle.terminate(reason=f"Superceded by commit {head_sha[:8]}")
    except Exception as check_err:
        logger.debug("No active workflow to cancel for '%s': %s", wid, check_err)

    try:
        return await client.start_workflow(
            PRReviewWorkflow.run,
            input_payload,
            id=wid,
            task_queue=tq,
            id_reuse_policy=WorkflowIDReusePolicy.ALLOW_DUPLICATE_FAILED_ONLY,
        )
    except WorkflowAlreadyStartedError:
        # If still active during race condition, terminate and restart
        try:
            handle = client.get_workflow_handle(wid)
            await handle.terminate(reason=f"Superceded by commit {head_sha[:8]}")
            return await client.start_workflow(
                PRReviewWorkflow.run,
                input_payload,
                id=wid,
                task_queue=tq,
                id_reuse_policy=WorkflowIDReusePolicy.ALLOW_DUPLICATE_FAILED_ONLY,
            )
        except Exception:
            return client.get_workflow_handle(wid)
