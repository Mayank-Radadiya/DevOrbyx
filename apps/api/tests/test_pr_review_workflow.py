import asyncio
import uuid
from typing import Any

import pytest
from temporalio import activity
from temporalio.client import WorkflowExecutionStatus, WorkflowFailureError
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from app.workflows.pr_review import (
    PRReviewWorkflow,
    PRReviewWorkflowInput,
    start_pr_review_workflow,
)


@pytest.mark.asyncio
async def test_pr_review_workflow_end_to_end_success():
    """Verify PRReviewWorkflow runs fetch_pr_diff_activity and generate_ai_review_activity."""
    repo_id = str(uuid.uuid4())

    org_id = str(uuid.uuid4())
    pr_number = 15
    commit_sha = "commit_sha_12345678"

    diff_payload = {
        "diff": "diff --git a/app.py b/app.py\n+ def new_feature(): pass",
        "files_changed": ["app.py"],
        "is_truncated": False,
        "total_files": 1,
        "raw_char_count": 55,
        "sanitized_char_count": 55,
    }

    review_payload = {
        "summary": "Looks good and adheres to all guidelines.",
        "guardrail_violations": [],
        "inline_comments": [],
        "approval_status": "APPROVE",
    }

    @activity.defn(name="fetch_pr_diff_activity")
    async def mock_fetch_diff(
        repo_id: str,
        repo_full_name: str,
        pr_number: int,
        installation_id: int | None = None,
        max_tokens: int = 30000,
    ) -> dict[str, Any]:
        return diff_payload

    @activity.defn(name="generate_ai_review_activity")
    async def mock_generate_review(
        repo_id: str,
        org_id: str,
        pr_number: int,
        pr_title: str,
        pr_body: str,
        diff_text: str,
        is_truncated: bool = False,
        model: str = "gpt-4o",
    ) -> dict[str, Any]:
        return review_payload

    @activity.defn(name="publish_pr_review_activity")
    async def mock_publish_review(
        repo_id: str,
        org_id: str,
        pr_number: int,
        commit_sha: str,
        repo_full_name: str,
        summary: str,
        inline_comments: list[dict[str, Any]] | None = None,
        approval_status: str = "COMMENT",
        installation_id: int | None = None,
        guardrail_violations: list[dict[str, Any]] | None = None,
        what_changed: str = "",
        why: str = "",
        impact: str = "",
    ) -> dict[str, Any]:
        return {"published": True, "comment_id": 1234}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-pr-tq-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[PRReviewWorkflow],
            activities=[mock_fetch_diff, mock_generate_review, mock_publish_review],
        ):
            input_payload = PRReviewWorkflowInput(
                repo_id=repo_id,
                org_id=org_id,
                pr_number=pr_number,
                head_sha=commit_sha,
                repo_full_name="devorbyx/sample",
                pr_title="feat: add feature",
                pr_body="feature body",
            )

            handle = await env.client.start_workflow(
                PRReviewWorkflow.run,
                input_payload,
                id=f"pr-review-{repo_id}-{pr_number}",
                task_queue=task_queue,
            )

            result = await handle.result()

            assert result["status"] == "completed"
            assert result["repo_id"] == repo_id
            assert result["org_id"] == org_id
            assert result["pr_number"] == pr_number
            assert result["head_sha"] == commit_sha
            assert result["review"]["approval_status"] == "APPROVE"
            assert result["is_truncated"] is False


@pytest.mark.asyncio
async def test_workflow_cancellation_on_rapid_subsequent_push():
    """The Workflow Cancellation Test:

    Start a PRReviewWorkflow for PR #10, then immediately start a second PRReviewWorkflow
    for PR #10 with a new commit SHA using start_pr_review_workflow.
    Assert that the first workflow run is cancelled/terminated and only the second one
    proceeds and completes.
    """
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    pr_number = 10
    first_sha = "sha_commit_11111"
    second_sha = "sha_commit_22222"

    workflow_events = []

    @activity.defn(name="fetch_pr_diff_activity")
    async def mock_fetch_diff(
        repo_id: str,
        repo_full_name: str,
        pr_number: int,
        installation_id: int | None = None,
        max_tokens: int = 30000,
    ) -> dict[str, Any]:
        # Simulate slight delay so the workflow is in-flight when next commit arrives
        await asyncio.sleep(5)
        return {
            "diff": "diff --git a/file.ts b/file.ts\n+ code",
            "files_changed": ["file.ts"],
            "is_truncated": False,
            "total_files": 1,
            "raw_char_count": 40,
            "sanitized_char_count": 40,
        }

    @activity.defn(name="generate_ai_review_activity")
    async def mock_generate_review(
        repo_id: str,
        org_id: str,
        pr_number: int,
        pr_title: str,
        pr_body: str,
        diff_text: str,
        is_truncated: bool = False,
        model: str = "gpt-4o",
    ) -> dict[str, Any]:
        workflow_events.append("llm_activity_executed")
        return {
            "summary": "Review for latest commit.",
            "guardrail_violations": [],
            "inline_comments": [],
            "approval_status": "APPROVE",
        }

    @activity.defn(name="publish_pr_review_activity")
    async def mock_publish_review(
        repo_id: str,
        org_id: str,
        pr_number: int,
        commit_sha: str,
        repo_full_name: str,
        summary: str,
        inline_comments: list[dict[str, Any]] | None = None,
        approval_status: str = "COMMENT",
        installation_id: int | None = None,
        guardrail_violations: list[dict[str, Any]] | None = None,
        what_changed: str = "",
        why: str = "",
        impact: str = "",
    ) -> dict[str, Any]:
        return {"published": True, "comment_id": 1234}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-cancel-tq-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[PRReviewWorkflow],
            activities=[mock_fetch_diff, mock_generate_review, mock_publish_review],
        ):
            # 1. Start workflow for first commit SHA
            handle_1 = await start_pr_review_workflow(
                client=env.client,
                repo_id=repo_id,
                org_id=org_id,
                pr_number=pr_number,
                head_sha=first_sha,
                repo_full_name="devorbyx/sample",
                pr_title="feat: work in progress",
                task_queue=task_queue,
            )

            # 2. Immediately start second workflow for PR #10 with second commit SHA
            handle_2 = await start_pr_review_workflow(
                client=env.client,
                repo_id=repo_id,
                org_id=org_id,
                pr_number=pr_number,
                head_sha=second_sha,
                repo_full_name="devorbyx/sample",
                pr_title="feat: finalized work",
                task_queue=task_queue,
            )

            # 3. Assert first workflow execution was terminated/cancelled
            with pytest.raises(WorkflowFailureError):
                await handle_1.result()

            first_run_id = (
                handle_1.first_execution_run_id or handle_1.result_run_id or handle_1.run_id
            )
            desc_1 = await env.client.get_workflow_handle(
                handle_1.id, run_id=first_run_id
            ).describe()
            assert desc_1.status in (
                WorkflowExecutionStatus.TERMINATED,
                WorkflowExecutionStatus.CANCELED,
            )

            # 4. Assert second workflow completes successfully
            result_2 = await handle_2.result()
            assert result_2["status"] == "completed"
            assert result_2["head_sha"] == second_sha
            assert result_2["pr_number"] == pr_number
            assert len(workflow_events) == 1
