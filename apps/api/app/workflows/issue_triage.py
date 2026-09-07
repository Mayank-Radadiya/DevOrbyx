"""Temporal Workflow for AI Issue Triage (Tasks 64-65: triage function + automation)."""

import logging
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.client import Client, WorkflowHandle
from temporalio.common import RetryPolicy, WorkflowIDReusePolicy
from temporalio.exceptions import WorkflowAlreadyStartedError

with workflow.unsafe.imports_passed_through():
    from app.activities.github_activities import format_clarification_comment
    from app.activities.issue_triage import (
        generate_issue_triage_activity,
        publish_issue_triage_activity,
    )
    from app.core.config import settings
    from app.schemas.issue_triage import IssueTriageInput

logger = logging.getLogger("devorbyx.workflows.issue_triage")


@workflow.defn(name="IssueTriageWorkflow")
class IssueTriageWorkflow:
    """Orchestrates AI issue triage and publishes feedback back to GitHub."""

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
                installation_id=input.get("installation_id"),
                repo_full_name=input.get("repo_full_name"),
                labels=list(input.get("labels") or []),
                config=input.get("config"),
            )

        logger.info(
            f"Starting IssueTriageWorkflow for repo_id={input.repo_id} "
            f"org_id={input.org_id} issue_number={input.issue_number}"
        )

        try:
            # Step 1: Classify issue, assemble context, and generate triage draft
            triage_output = await workflow.execute_activity(
                generate_issue_triage_activity,
                args=[
                    input.repo_id,
                    input.org_id,
                    input.issue_number,
                    input.title,
                    input.body,
                    input.issue_id,
                    input.labels,
                ],
                start_to_close_timeout=timedelta(minutes=5),
                retry_policy=RetryPolicy(
                    initial_interval=timedelta(seconds=2),
                    backoff_coefficient=2.0,
                    maximum_interval=timedelta(seconds=30),
                    maximum_attempts=3,
                ),
            )

            triage_dict = triage_output.get("triage", {})
            initial_response = triage_dict.get("initial_response", "")
            suggested_labels = triage_dict.get("suggested_labels", [])

            # Step 2: Evaluate repository .devorbit.yml configuration (Task 199)
            # Opt-in strictness: auto_request_clarification must be explicitly enabled
            repo_config = (
                input.config if (input.config is not None) else triage_output.get("config", {})
            )
            auto_request_clarification = bool(repo_config.get("auto_request_clarification", False))

            # Step 3: Determine if issue is low-quality
            is_low_quality = (
                bool(triage_dict.get("is_low_quality", False))
                or bool(triage_dict.get("missing_information"))
                or float(triage_dict.get("quality_score", 1.0)) < 0.7
            )

            # Step 4: Conditional automated commenting with issue state preservation
            # When opted in AND low-quality, trigger the clarification comment action.
            # When opted out (or not low-quality), DO NOT post any clarification comment.
            clarification_comment = ""
            if auto_request_clarification and is_low_quality:
                clarification_comment = format_clarification_comment(
                    initial_response=initial_response,
                    missing_information=triage_dict.get("missing_information", []),
                )

            # Step 5: Publish feedback (comment & labels) back to GitHub via Next.js internal API
            publish_res = None
            if clarification_comment or suggested_labels:
                publish_res = await workflow.execute_activity(
                    publish_issue_triage_activity,
                    args=[
                        input.repo_id,
                        input.org_id,
                        input.issue_number,
                        clarification_comment,
                        suggested_labels,
                        input.installation_id,
                        input.repo_full_name,
                    ],
                    start_to_close_timeout=timedelta(minutes=2),
                    retry_policy=RetryPolicy(
                        initial_interval=timedelta(seconds=2),
                        backoff_coefficient=2.0,
                        maximum_interval=timedelta(seconds=30),
                        maximum_attempts=3,
                    ),
                )
            else:
                publish_res = {
                    "status": "skipped",
                    "reason": "clarification_comment_skipped_opt_in_disabled",
                    "auto_request_clarification": auto_request_clarification,
                    "is_low_quality": is_low_quality,
                }

            return {
                "status": "success",
                "repo_id": input.repo_id,
                "org_id": input.org_id,
                "issue_number": input.issue_number,
                "issue_id": input.issue_id,
                "triage": triage_dict,
                "publish": publish_res,
                "auto_request_clarification": auto_request_clarification,
                "is_low_quality": is_low_quality,
                "clarification_posted": bool(clarification_comment),
            }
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
    repo_full_name: str | None = None,
    installation_id: int | None = None,
    workflow_id: str | None = None,
    task_queue: str | None = None,
    labels: list[str] | None = None,
    config: dict[str, Any] | None = None,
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
        repo_full_name=repo_full_name,
        installation_id=installation_id,
        labels=labels or [],
        config=config,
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
