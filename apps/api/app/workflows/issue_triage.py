"""Temporal Workflow for AI Issue Triage (Task 64)."""

import logging
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.client import Client, WorkflowHandle
from temporalio.common import RetryPolicy, WorkflowIDReusePolicy
from temporalio.exceptions import WorkflowAlreadyStartedError

with workflow.unsafe.imports_passed_through():
    from app.activities.issue_triage import generate_issue_triage_activity
    from app.core.config import settings
    from app.schemas.issue_triage import IssueTriageInput

logger = logging.getLogger("devorbyx.workflows.issue_triage")


@workflow.defn(name="IssueTriageWorkflow")
class IssueTriageWorkflow:
    """Orchestrates AI issue classification, RAG context gathering, and initial responses."""

    @workflow.run
    async def run(self, input: IssueTriageInput | dict[str, Any]) -> dict[str, Any]:
        if isinstance(input, dict):
            input = IssueTriageInput(
                repo_id=input.get("repo_id", ""),
                org_id=input.get("org_id", ""),
                issue_number=int(input.get("issue_number", 0)),
                title=input.get("title", ""),
                body=input.get("body", ""),
                issue_id=input.get("issue_id"),
            )

        logger.info(
            f"Starting IssueTriageWorkflow for repo_id={input.repo_id} "
            f"org_id={input.org_id} issue_number={input.issue_number}"
        )

        try:
            triage_output = await workflow.execute_activity(
                generate_issue_triage_activity,
                args=[
                    input.repo_id,
                    input.org_id,
                    input.issue_number,
                    input.title,
                    input.body,
                    input.issue_id,
                ],
                start_to_close_timeout=timedelta(minutes=5),
                retry_policy=RetryPolicy(
                    initial_interval=timedelta(seconds=2),
                    backoff_coefficient=2.0,
                    maximum_interval=timedelta(seconds=30),
                    maximum_attempts=3,
                ),
            )
            return triage_output
        except Exception as exc:
            logger.error(
                f"IssueTriageWorkflow activity execution failed: {exc}",
                exc_info=True,
            )
            return {
                "status": "workflow_error",
                "repo_id": input.repo_id,
                "org_id": input.org_id,
                "issue_number": input.issue_number,
                "issue_id": input.issue_id,
                "error": str(exc),
            }


async def start_issue_triage(
    client: Client,
    repo_id: str,
    org_id: str,
    issue_number: int,
    title: str,
    body: str = "",
    issue_id: str | None = None,
    workflow_id: str | None = None,
    task_queue: str | None = None,
) -> WorkflowHandle:
    """Dispatches the IssueTriageWorkflow with collision-safe workflow ID."""
    wid = workflow_id or f"issue-triage-{repo_id}-{issue_number}"
    tq = task_queue or getattr(settings, "TEMPORAL_TASK_QUEUE", "devorbyx-ingestion-queue")

    input_payload = IssueTriageInput(
        repo_id=repo_id,
        org_id=org_id,
        issue_number=issue_number,
        title=title,
        body=body,
        issue_id=issue_id,
    )

    try:
        return await client.start_workflow(
            IssueTriageWorkflow.run,
            input_payload,
            id=wid,
            task_queue=tq,
            id_reuse_policy=WorkflowIDReusePolicy.ALLOW_DUPLICATE_FAILED_ONLY,
        )
    except WorkflowAlreadyStartedError:
        logger.info("Issue triage workflow '%s' already active; returning handle.", wid)
        return client.get_workflow_handle(wid)
