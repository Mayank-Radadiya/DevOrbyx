"""Task 114: AutoFixWorkflow — agentic auto-remediation for critical guardrail violations.

Pipeline (all GitHub interaction via REST, never a local clone):
  1. fetch_violation_context_activity — load violation + raw file content.
  2. generate_fix_activity           — LLM rewrites the full corrected file.
  3. commit_fix_activity             — Git Database API commit on devorbit/fix-*.
  4. create_fix_pr_activity          — open the fix PR, mark task 'committed'.

Any failure marks the remediation task 'failed' with an error_message before
re-raising, so tasks never hang in 'generating'.
"""

import logging
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.common import RetryPolicy

with workflow.unsafe.imports_passed_through():
    from app.activities.github_git_activities import (
        commit_fix_activity,
        create_fix_pr_activity,
        fetch_violation_context_activity,
        generate_fix_activity,
        mark_remediation_failed_activity,
    )
    from app.activities.notifications import send_in_app_notification_activity

logger = logging.getLogger("devorbyx.workflows.remediation")

_DEFAULT_RETRY = RetryPolicy(
    initial_interval=timedelta(seconds=2),
    backoff_coefficient=2.0,
    maximum_interval=timedelta(seconds=60),
    maximum_attempts=3,
)


@dataclass
class AutoFixWorkflowInput:
    """Strongly typed input payload; matches apps/web/src/lib/temporal.ts."""

    task_id: str
    guardrail_log_id: str
    repo_id: str
    org_id: str
    file_path: str | None = None
    rule_name: str | None = None
    violation_message: str | None = None
    triggered_by_user_id: str | None = None


@workflow.defn(name="AutoFixWorkflow")
class AutoFixWorkflow:
    """Durable workflow that attempts to auto-fix a critical guardrail violation."""

    @workflow.run
    async def run(self, input: AutoFixWorkflowInput | dict[str, Any]) -> dict[str, Any]:
        if isinstance(input, dict):
            input = AutoFixWorkflowInput(
                task_id=input.get("task_id", ""),
                guardrail_log_id=input.get("guardrail_log_id", ""),
                repo_id=input.get("repo_id", ""),
                org_id=input.get("org_id", ""),
                file_path=input.get("file_path"),
                rule_name=input.get("rule_name"),
                violation_message=input.get("violation_message"),
                triggered_by_user_id=input.get("triggered_by_user_id"),
            )

        workflow.logger.info(
            "Starting AutoFixWorkflow for task %s (guardrail_log %s)",
            input.task_id,
            input.guardrail_log_id,
        )

        try:
            # Step 1: Load violation + violating file content from GitHub.
            ctx = await workflow.execute_activity(
                fetch_violation_context_activity,
                args=[input.task_id],
                start_to_close_timeout=timedelta(minutes=2),
                retry_policy=_DEFAULT_RETRY,
            )

            # Step 2: LLM generates the fully corrected file content.
            fix_res = await workflow.execute_activity(
                generate_fix_activity,
                args=[
                    ctx["file_path"],
                    ctx["file_content"],
                    ctx["violation_message"],
                    ctx["rule_name"],
                    "gpt-4o",
                    input.org_id,
                ],
                start_to_close_timeout=timedelta(minutes=10),
                retry_policy=_DEFAULT_RETRY,
            )

            # Step 3: Commit the fix via the Git Database API (no local clone).
            commit_res = await workflow.execute_activity(
                commit_fix_activity,
                args=[
                    ctx["repo_full_name"],
                    ctx["base_branch"],
                    ctx["file_path"],
                    fix_res["fixed_code"],
                    input.guardrail_log_id,
                    ctx["violation_message"],
                    ctx["installation_id"],
                ],
                start_to_close_timeout=timedelta(minutes=2),
                retry_policy=_DEFAULT_RETRY,
            )

            # Step 4: Open the PR and mark the task 'committed'.
            pr_res = await workflow.execute_activity(
                create_fix_pr_activity,
                args=[
                    input.task_id,
                    ctx["repo_full_name"],
                    commit_res["fix_branch"],
                    ctx["base_branch"],
                    ctx["file_path"],
                    ctx["violation_message"],
                    ctx["installation_id"],
                ],
                start_to_close_timeout=timedelta(minutes=2),
                retry_policy=_DEFAULT_RETRY,
            )

            workflow.logger.info(
                "AutoFixWorkflow completed for task %s: %s",
                input.task_id,
                pr_res.get("pr_url"),
            )

            # Task 125: Best-effort notification to the requester / PR initiator
            try:
                await workflow.execute_activity(
                    send_in_app_notification_activity,
                    args=[
                        {
                            "user_id": input.triggered_by_user_id,
                            "org_id": input.org_id,
                            "type": "remediation_complete",
                            "title": "Auto-Remediation Fix Committed",
                            "message": (
                                f"Auto-fix PR #{pr_res.get('pr_number')} was created for "
                                f"{ctx['file_path']}."
                            ),
                            "action_url": pr_res.get("pr_url"),
                        }
                    ],
                    start_to_close_timeout=timedelta(seconds=30),
                    retry_policy=_DEFAULT_RETRY,
                )
            except Exception as notify_exc:
                workflow.logger.warning(
                    "remediation_complete notification failed for task %s: %s",
                    input.task_id,
                    notify_exc,
                )

            return {
                "status": "committed",
                "task_id": input.task_id,
                "guardrail_log_id": input.guardrail_log_id,
                "fix_branch": commit_res["fix_branch"],
                "commit_sha": commit_res["commit_sha"],
                **pr_res,
            }
        except Exception as err:
            error_message = str(err) or err.__class__.__name__
            workflow.logger.warning(
                "AutoFixWorkflow failed for task %s: %s", input.task_id, error_message
            )
            try:
                await workflow.execute_activity(
                    mark_remediation_failed_activity,
                    args=[input.task_id, error_message],
                    start_to_close_timeout=timedelta(seconds=30),
                    retry_policy=RetryPolicy(maximum_attempts=2),
                )
            except Exception as mark_err:
                workflow.logger.error(
                    "Failed to persist 'failed' status for task %s: %s",
                    input.task_id,
                    mark_err,
                )
            raise
