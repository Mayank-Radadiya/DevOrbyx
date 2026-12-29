"""Temporal Run Workflow for Epic 7 autonomous execution pipeline (Tasks 67+).

Stage-1 scope: plan generation → awaiting_approval → approve/reject/edit_plan
signals. Later stages extend run() between approval and completion.
"""

import logging
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.client import Client, WorkflowHandle
from temporalio.common import RetryPolicy, WorkflowIDReusePolicy
from temporalio.exceptions import ApplicationError, WorkflowAlreadyStartedError

with workflow.unsafe.imports_passed_through():
    import asyncio

    from temporalio.common import RetryPolicy
    from temporalio.exceptions import CancelledError as TemporalCancelledError

    from app.activities.email_activities import send_email_gate_notification_activity
    from app.activities.github_activities import update_ci_failure_status_activity
    from app.activities.github_comment_activities import (
        create_issue_comment_activity,
        update_issue_comment_activity,
    )
    from app.activities.notifications import (
        dispatch_clarification_notification_activity,
        dispatch_takeover_notification_activity,
        get_maintainer_recipients_activity,
        send_in_app_notification_activity,
    )
    from app.activities.review_activities import preflight_review_activity
    from app.activities.run_agent import execute_agent_loop_activity
    from app.activities.run_execution import (
        cleanup_run_branch_activity,
        provision_sandbox_activity,
        teardown_sandbox_activity,
    )
    from app.activities.run_gate_b import (
        collect_sandbox_diff_activity,
        persist_gate_b_rejection_activity,
        rogue_agent_rollback_activity,
    )
    from app.activities.run_planning import (
        generate_work_plan_activity,
        get_gate_inputs_activity,
        persist_gate_a_rejection_activity,
        record_run_event_activity,
        regenerate_work_plan_activity,
        run_workflow_input_from_dict,
        update_run_status_activity,
    )
    from app.activities.run_publish import create_pr_activity
    from app.activities.run_testing import run_tests_activity
    from app.activities.slack_notifications import send_slack_gate_notification_activity
    from app.core.config import settings
    from app.schemas.run import RunWorkflowInput
    from app.services.gate_a import evaluate_gate_a
    from app.services.gate_b import evaluate_gate_b
    from app.services.sandbox.base import SANDBOX_REFUSAL, sandbox_refusal_cause

logger = logging.getLogger("devorbyx.workflows.run")

DEFAULT_RETRY = RetryPolicy(
    initial_interval=timedelta(seconds=2),
    backoff_coefficient=2.0,
    maximum_interval=timedelta(seconds=30),
    maximum_attempts=3,
    non_retryable_error_types=["NotFoundError", SANDBOX_REFUSAL],
)

# Task 193: max clarifying questions per run before hard-failing to human
# takeover. Local constant — the workflow sandbox must not import agent_loop.
MAX_CLARIFYING_QUESTIONS = 3

# Task 165: Slack dispatch rides 429s/5xx with exponential backoff so the
# message is eventually delivered; graceful skips never raise.
SLACK_RETRY = RetryPolicy(
    initial_interval=timedelta(seconds=5),
    backoff_coefficient=2.0,
    maximum_interval=timedelta(minutes=2),
    maximum_attempts=5,
    non_retryable_error_types=["NotFoundError"],
)

# Task 168: one sticky GitHub issue comment per run — created at start, then
# PATCHed (never chained into new comments) at approval gates and terminal
# states so developers stay on GitHub without email spam.
_COMMENT_START = "🤖 DevOrbit AI has picked up this issue and is working on it."
_COMMENT_AWAITING_APPROVAL = (
    "⏸️ DevOrbit AI generated a plan and is awaiting human approval. "
    "Review the plan on the DevOrbit dashboard."
)
_COMMENT_BUDGET_PAUSED = (
    "⏸️ Run paused: budget cap exceeded. Raise the cap from the DevOrbit dashboard to resume."
)
_COMMENT_TEST_FAILED = "❌ DevOrbit AI finished but the changes failed testing."
_COMMENT_BYOK_FAILED = "❌ Run failed: LLM provider key rejected."
_COMMENT_CANCELLED = "🚫 Run cancelled."
_COMMENT_REJECTED = "🚫 The generated plan was rejected by a maintainer."
_COMMENT_ROGUE = (
    "🚫 Run halted at Gate B: the executed diff violated no-go zone / blast-radius checks."
)
_COMMENT_TAKEOVER = "🤝 Run handed over to a human maintainer."
_COMMENT_CLARIFYING = (
    "⏸️ DevOrbit AI needs clarification before continuing. "
    "Answer the question on the DevOrbit dashboard to resume."
)
_COMMENT_FAILED = "❌ Run failed due to an internal error."
_COMMENT_COMPLETED = "✅ DevOrbit AI completed the run."


@workflow.defn(name="RunWorkflow")
class RunWorkflow:
    """Orchestrates one autonomous run: plan → gate(s) → execution → PR."""

    def __init__(self) -> None:
        self._decision: str | None = None  # "approved" | "rejected"
        self._budget_resumed_by: str | None = None  # Task 92 resume signal
        self._run_resumed = False  # Task 162 resume_run signal
        self._cancel_requested = False  # Task 162 cancel signal
        self._cancel_reason: str | None = None
        self._retry_tests_requested = False
        self._decision_by: str | None = None
        self._reject_reason: str | None = None
        self._edit_request: dict[str, str] | None = None
        self._human_takeover_requested = False  # Task 143 human takeover signal
        self._human_takeover_by: str | None = None
        self._clarifying_attempts = 0  # Task 193: cap questions per run
        self._clarification_received = False  # Task 194: clarification signal
        self._clarification_answer: str | None = None
        self._clarification_user_id: str | None = None
        self._issue_comment_id: int | None = None  # Task 168 sticky GitHub comment
        self._pr_url: str | None = None  # Task 168 PR link for the terminal comment

    # ---- Signals ---------------------------------------------------------

    @workflow.signal
    async def approve(self, user_id: str = "") -> None:
        if self._decision is None:
            self._decision = "approved"
            self._decision_by = user_id or None

    @workflow.signal
    async def reject(self, user_id: str = "", reason: str = "") -> None:
        if self._decision is None:
            self._decision = "rejected"
            self._decision_by = user_id or None
            self._reject_reason = reason or None

    @workflow.signal
    async def edit_plan(self, instruction: str = "", user_id: str = "") -> None:
        """Steering request (Task 69); honored only while awaiting approval."""
        if self._decision is None and instruction:
            self._edit_request = {"instruction": instruction, "user_id": user_id}

    @workflow.signal
    async def human_takeover(self, user_id: str = "") -> None:
        """Task 143: maintainer soft handoff signal to take over active run."""
        self._human_takeover_requested = True
        self._human_takeover_by = user_id or None

    # ---- Main ------------------------------------------------------------

    @workflow.signal
    async def resume_run(self, user_id: str = "") -> None:
        """Task 162: signal to resume run after budget intervention."""
        self._run_resumed = True
        self._budget_resumed_by = user_id or None

    @workflow.signal
    async def resume_budget(self, user_id: str = "") -> None:
        """Task 92/162: maintainer raised the budget cap; continue the run."""
        self._run_resumed = True
        self._budget_resumed_by = user_id or None

    @workflow.signal
    async def cancel(self, reason: str = "") -> None:
        """Task 162: maintainer or system signal to cancel workflow."""
        self._cancel_requested = True
        self._cancel_reason = reason or "Cancelled by signal"

    @workflow.signal
    async def retry_tests(self) -> None:
        """Task 98: maintainer fixed the commands; run tests again."""
        self._retry_tests_requested = True

    @workflow.signal
    async def clarification_provided(
        self, answer: str | dict[str, Any] = "", user_id: str = ""
    ) -> None:
        """Task 194: human provided clarification answer to resume agent loop."""
        if isinstance(answer, dict):
            self._clarification_answer = str(answer.get("answer") or answer.get("text") or "")
            self._clarification_user_id = str(answer.get("user_id") or user_id or "")
        else:
            self._clarification_answer = str(answer) if answer is not None else ""
            self._clarification_user_id = user_id or None
        self._clarification_received = True

    async def _handle_human_takeover(self, input: RunWorkflowInput) -> dict[str, Any]:
        """Handle human takeover (Tasks 143 & 145):
        1. Tear down sandbox compute (preserving GitHub branch).
        2. Update DB status to 'human_takeover'.
        3. Record human_takeover_initiated event.
        4. Aggregate progress summary & construct GitHub compare URL.
        5. Dispatch takeover notification to org Maintainers and Owners.
        """
        run_id = input.run_id
        try:
            await workflow.execute_activity(
                teardown_sandbox_activity,
                args=[run_id],
                start_to_close_timeout=timedelta(minutes=5),
                retry_policy=DEFAULT_RETRY,
            )
        except Exception:  # noqa: BLE001 - best-effort teardown
            pass

        await workflow.execute_activity(
            update_run_status_activity,
            args=[run_id, "human_takeover"],
            start_to_close_timeout=timedelta(minutes=1),
            retry_policy=DEFAULT_RETRY,
        )
        # Task 168: hand-off is a terminal state from the issue's perspective.
        await self._update_issue_comment(input, _COMMENT_TAKEOVER)

        try:
            await workflow.execute_activity(
                record_run_event_activity,
                args=[
                    run_id,
                    "human_takeover_initiated",
                    f"Human takeover initiated by {self._human_takeover_by or 'maintainer'}",
                ],
                start_to_close_timeout=timedelta(seconds=30),
                retry_policy=DEFAULT_RETRY,
            )
        except Exception:  # noqa: BLE001
            pass

        takeover_notify_result = {}
        try:
            takeover_notify_result = await workflow.execute_activity(
                dispatch_takeover_notification_activity,
                args=[run_id, input.org_id, input.repo_id, self._human_takeover_by],
                start_to_close_timeout=timedelta(minutes=1),
                retry_policy=DEFAULT_RETRY,
            )
        except Exception as notify_exc:
            workflow.logger.warning(
                "dispatch_takeover_notification failed for run %s: %s",
                run_id,
                notify_exc,
            )

        return {
            "status": "human_takeover",
            "run_id": run_id,
            "decided_by": self._human_takeover_by,
            "branch_name": takeover_notify_result.get("branch_name"),
            "summary": takeover_notify_result.get("summary"),
            "action_url": takeover_notify_result.get("action_url"),
            "notified_count": takeover_notify_result.get("notified_count", 0),
        }

    async def _handle_clarifying_question(
        self, input: RunWorkflowInput, question: str
    ) -> dict[str, Any] | str:
        """Handle clarifying question from agent (Tasks 193 & 194):
        1. Cap questions per run: past MAX_CLARIFYING_QUESTIONS, hard-fail to takeover.
        2. Best-effort teardown of sandbox compute so paused run doesn't hold resources.
        3. Update sticky GitHub issue comment and optionally post question comment.
        4. Update DB status to 'paused_awaiting_clarification'.
        5. Record clarifying_question_asked event.
        6. Dispatch clarification notification to assignee / triggered_by_user.
        7. Wait for clarification_provided signal, human takeover, cancel signal, or 7-day timeout.
        8. On timeout: mark cancelled with 7-day timeout message, update
           issue comment, return cancelled dict.
        9. On cancel: mark cancelled with cancel reason, update issue comment,
           return cancelled dict.
        10. On human takeover: delegate to _handle_human_takeover.
        11. On clarification_provided:
            - Record clarification_provided event.
            - Re-provision sandbox (status -> sandbox_provisioning ->
              provision_sandbox_activity -> executing).
            - Update sticky issue comment back to working.
            - Return the clarification answer string to resume agent loop.
        """
        self._clarifying_attempts += 1
        if self._clarifying_attempts >= MAX_CLARIFYING_QUESTIONS:
            self._human_takeover_requested = True
            self._human_takeover_by = self._human_takeover_by or "system"
            return await self._handle_human_takeover(input)

        run_id = input.run_id

        # 2. Best-effort teardown of sandbox compute
        try:
            await workflow.execute_activity(
                teardown_sandbox_activity,
                args=[run_id],
                start_to_close_timeout=timedelta(minutes=5),
                retry_policy=DEFAULT_RETRY,
            )
        except Exception:  # noqa: BLE001 - best-effort teardown
            pass

        # 3. Update sticky comment and optionally post question comment
        await self._update_issue_comment(input, _COMMENT_CLARIFYING)
        if not getattr(input, "is_synthetic", False) and not getattr(input, "ci_failure_id", None):
            try:
                clarification_msg = (
                    f"❓ **DevOrbit AI needs clarification before continuing:**\n\n"
                    f"> {question}\n\n"
                    f"Please reply in the DevOrbit dashboard to resume execution."
                )
                await workflow.execute_activity(
                    create_issue_comment_activity,
                    args=[
                        run_id,
                        input.repo_id,
                        clarification_msg,
                    ],
                    start_to_close_timeout=timedelta(minutes=1),
                    retry_policy=DEFAULT_RETRY,
                )
            except Exception as exc:  # noqa: BLE001 - best effort
                workflow.logger.warning(
                    "create clarification comment failed for run %s: %s", run_id, exc
                )

        # 4. Update run status in DB
        await workflow.execute_activity(
            update_run_status_activity,
            args=[run_id, "paused_awaiting_clarification", question],
            start_to_close_timeout=timedelta(minutes=1),
            retry_policy=DEFAULT_RETRY,
        )

        # 5. Record run event
        await workflow.execute_activity(
            record_run_event_activity,
            args=[run_id, "clarifying_question_asked", question],
            start_to_close_timeout=timedelta(seconds=30),
            retry_policy=DEFAULT_RETRY,
        )

        # 6. Dispatch notification to assignee / triggered_by_user
        try:
            await workflow.execute_activity(
                dispatch_clarification_notification_activity,
                args=[
                    run_id,
                    input.org_id,
                    input.repo_id,
                    question,
                    input.triggered_by_user_id,
                ],
                start_to_close_timeout=timedelta(minutes=1),
                retry_policy=DEFAULT_RETRY,
            )
        except Exception as notify_exc:  # noqa: BLE001 - best effort
            workflow.logger.warning(
                "dispatch_clarification_notification failed for run %s: %s",
                run_id,
                notify_exc,
            )

        # 7. Wait for signal or timeout (7 days)
        try:
            await workflow.wait_condition(
                lambda: (
                    self._clarification_received
                    or self._human_takeover_requested
                    or self._cancel_requested
                ),
                timeout=timedelta(days=7),
            )
        except TimeoutError:
            await self._update_issue_comment(input, _COMMENT_CANCELLED)
            reason = "Zombie workflow: paused_awaiting_clarification timed out after 7 days"
            await workflow.execute_activity(
                update_run_status_activity,
                args=[run_id, "cancelled", reason],
                start_to_close_timeout=timedelta(minutes=1),
                retry_policy=DEFAULT_RETRY,
            )
            return {
                "status": "cancelled",
                "run_id": run_id,
                "rejection_reason": reason,
            }

        # 8. Check cancellation
        if self._cancel_requested:
            await self._update_issue_comment(input, _COMMENT_CANCELLED)
            await workflow.execute_activity(
                update_run_status_activity,
                args=[run_id, "cancelled", self._cancel_reason],
                start_to_close_timeout=timedelta(minutes=1),
                retry_policy=DEFAULT_RETRY,
            )
            return {
                "status": "cancelled",
                "run_id": run_id,
                "rejection_reason": self._cancel_reason,
            }

        # 9. Check human takeover
        if self._human_takeover_requested:
            return await self._handle_human_takeover(input)

        # 10. Clarification answered: resume agent execution
        answer = self._clarification_answer or ""
        self._clarification_received = False
        self._clarification_answer = None
        self._clarification_user_id = None

        await workflow.execute_activity(
            record_run_event_activity,
            args=[
                run_id,
                "clarification_provided",
                f"Clarification answered: {answer[:300]}",
            ],
            start_to_close_timeout=timedelta(seconds=30),
            retry_policy=DEFAULT_RETRY,
        )

        await self._update_issue_comment(input, _COMMENT_START)

        # Re-provision sandbox
        await workflow.execute_activity(
            update_run_status_activity,
            args=[run_id, "sandbox_provisioning"],
            start_to_close_timeout=timedelta(minutes=1),
            retry_policy=DEFAULT_RETRY,
        )
        await workflow.execute_activity(
            provision_sandbox_activity,
            args=[
                run_id,
                input.repo_id,
                self._decision_by or input.triggered_by_user_id,
            ],
            start_to_close_timeout=timedelta(minutes=5),
            retry_policy=DEFAULT_RETRY,
        )
        await workflow.execute_activity(
            update_run_status_activity,
            args=[run_id, "executing"],
            start_to_close_timeout=timedelta(minutes=1),
            retry_policy=DEFAULT_RETRY,
        )

        return answer

    # ---- Task 168: GitHub issue comment sync -------------------------------

    async def _post_issue_comment(self, input: RunWorkflowInput, body: str) -> None:
        """Create the run's sticky comment on the source issue (one per run).

        Best-effort: a locked/deleted issue or network failure (the activities
        skip those) must never fail the Temporal workflow. Synthetic issues
        (e.g. CI failure runs) skip external GitHub comment sync.
        """
        if getattr(input, "is_synthetic", False) or getattr(input, "ci_failure_id", None):
            return
        try:
            result = await workflow.execute_activity(
                create_issue_comment_activity,
                args=[input.run_id, input.repo_id, body],
                start_to_close_timeout=timedelta(minutes=1),
                retry_policy=DEFAULT_RETRY,
            )
        except Exception as exc:  # noqa: BLE001 - must never fail the run
            workflow.logger.warning("create issue comment failed for run %s: %s", input.run_id, exc)
            return
        comment_id = result.get("comment_id") if result else None
        if comment_id:
            self._issue_comment_id = comment_id

    async def _update_issue_comment(self, input: RunWorkflowInput, body: str) -> None:
        """PATCH the sticky comment with the latest lifecycle state."""
        if getattr(input, "is_synthetic", False) or getattr(input, "ci_failure_id", None):
            return
        if self._issue_comment_id is None:
            return
        try:
            await workflow.execute_activity(
                update_issue_comment_activity,
                args=[input.run_id, input.repo_id, self._issue_comment_id, body],
                start_to_close_timeout=timedelta(minutes=1),
                retry_policy=DEFAULT_RETRY,
            )
        except Exception as exc:  # noqa: BLE001 - must never fail the run
            workflow.logger.warning("update issue comment failed for run %s: %s", input.run_id, exc)

    @workflow.run
    async def run(self, input: RunWorkflowInput | dict[str, Any]) -> dict[str, Any]:
        if isinstance(input, dict):
            input = run_workflow_input_from_dict(input)

        logger.info(
            "RunWorkflow started run_id=%s repo_id=%s org_id=%s",
            input.run_id,
            input.repo_id,
            input.org_id,
        )

        sandbox_provisioning_started = False
        try:
            await workflow.execute_activity(
                update_run_status_activity,
                args=[input.run_id, "plan_generating"],
                start_to_close_timeout=timedelta(minutes=1),
                retry_policy=DEFAULT_RETRY,
            )

            # Task 168: sticky comment so the dev never leaves GitHub to learn
            # DevOrbit picked up the issue.
            await self._post_issue_comment(input, _COMMENT_START)

            plan_result = await workflow.execute_activity(
                generate_work_plan_activity,
                args=[
                    input.run_id,
                    input.repo_id,
                    input.org_id,
                    input.title,
                    input.body,
                    input.triggered_by_user_id,
                ],
                start_to_close_timeout=timedelta(minutes=5),
                retry_policy=DEFAULT_RETRY,
            )

            # Task 68: the generated plan is visible while Gate A re-checks it.
            await workflow.execute_activity(
                update_run_status_activity,
                args=[input.run_id, "plan_generated"],
                start_to_close_timeout=timedelta(minutes=1),
                retry_policy=DEFAULT_RETRY,
            )

            # Stage 3 (Tasks 75/76): deterministic Gate A — no LLM call.
            # A failing plan is auto-rejected and never reaches awaiting_approval;
            # steering regenerates and every regeneration re-runs the gate.
            while True:
                await workflow.execute_activity(
                    update_run_status_activity,
                    args=[input.run_id, "gate_a_checking"],
                    start_to_close_timeout=timedelta(minutes=1),
                    retry_policy=DEFAULT_RETRY,
                )
                gate_inputs = await workflow.execute_activity(
                    get_gate_inputs_activity,
                    args=[input.repo_id, input.run_id],
                    start_to_close_timeout=timedelta(seconds=30),
                    retry_policy=DEFAULT_RETRY,
                )
                gate = evaluate_gate_a(
                    plan_result.get("plan") or {},
                    gate_inputs.get("no_go_zones") or [],
                    gate_inputs.get("max_files_changed"),
                    gate_inputs.get("max_lines_changed"),
                )

                if not gate.passed:
                    await workflow.execute_activity(
                        update_run_status_activity,
                        args=[input.run_id, "auto_rejected"],
                        start_to_close_timeout=timedelta(minutes=1),
                        retry_policy=DEFAULT_RETRY,
                    )
                    await workflow.execute_activity(
                        persist_gate_a_rejection_activity,
                        args=[input.run_id, [v.as_dict() for v in gate.violations]],
                        start_to_close_timeout=timedelta(minutes=1),
                        retry_policy=DEFAULT_RETRY,
                    )
                    # Approve/reject endpoints 409 on auto_rejected runs; only
                    # steering (or a manual decision/takeover) moves us forward.
                    await workflow.wait_condition(
                        lambda: (
                            self._edit_request is not None
                            or self._decision is not None
                            or self._human_takeover_requested
                        )
                    )
                    if self._human_takeover_requested:
                        return await self._handle_human_takeover(input)
                    if self._decision is not None:
                        break
                    req, self._edit_request = self._edit_request, None
                    assert req is not None
                    await workflow.execute_activity(
                        update_run_status_activity,
                        args=[input.run_id, "plan_generating"],
                        start_to_close_timeout=timedelta(minutes=1),
                        retry_policy=DEFAULT_RETRY,
                    )
                    plan_result = await workflow.execute_activity(
                        regenerate_work_plan_activity,
                        args=[
                            input.run_id,
                            input.repo_id,
                            input.org_id,
                            input.title,
                            input.body,
                            req["instruction"],
                            req["user_id"],
                        ],
                        start_to_close_timeout=timedelta(minutes=5),
                        retry_policy=DEFAULT_RETRY,
                    )
                    continue  # re-run Gate A on the regenerated plan

                await workflow.execute_activity(
                    update_run_status_activity,
                    args=[input.run_id, "awaiting_approval"],
                    start_to_close_timeout=timedelta(minutes=1),
                    retry_policy=DEFAULT_RETRY,
                )
                # Task 168: update the sticky comment for the Gate A pause.
                await self._update_issue_comment(input, _COMMENT_AWAITING_APPROVAL)
                # Task 81: notify EVERY Owner/Maintainer of the org (the
                # requester is included when they hold one of those roles).
                # Best-effort side effects — a notification failure must not
                # kill the run.
                try:
                    recipient_ids = await workflow.execute_activity(
                        get_maintainer_recipients_activity,
                        args=[input.org_id],
                        start_to_close_timeout=timedelta(seconds=30),
                        retry_policy=DEFAULT_RETRY,
                    )
                    if input.triggered_by_user_id and input.triggered_by_user_id not in (
                        recipient_ids or []
                    ):
                        # Requester always hears about their own run.
                        recipient_ids = list(recipient_ids or []) + [input.triggered_by_user_id]
                    for recipient in recipient_ids or []:
                        await workflow.execute_activity(
                            send_in_app_notification_activity,
                            args=[
                                {
                                    "user_id": recipient,
                                    "org_id": input.org_id,
                                    "type": "approval_requested",
                                    "title": "Plan awaiting your approval",
                                    "message": (
                                        f'The agent drafted a work plan for "{input.title}" '
                                        "and needs a maintainer decision."
                                    ),
                                    "action_url": f"/runs/{input.run_id}",
                                }
                            ],
                            start_to_close_timeout=timedelta(seconds=30),
                            retry_policy=DEFAULT_RETRY,
                        )
                except Exception as notify_exc:
                    workflow.logger.warning(
                        "approval_requested notification failed for run %s: %s",
                        input.run_id,
                        notify_exc,
                    )
                # Task 165: Slack Gate A approval (best-effort, augments in-app).
                # Only display fields cross the wire — never tokens.
                try:
                    plan = plan_result.get("plan") or {}
                    await workflow.execute_activity(
                        send_slack_gate_notification_activity,
                        args=[
                            {
                                "org_id": input.org_id,
                                "run_id": input.run_id,
                                "kind": "gate_a",
                                "title": input.title,
                                "planSummary": str(plan.get("summary") or ""),
                                "estimatedFiles": int(plan.get("estimatedTotalFiles") or 0),
                                "estimatedLines": int(plan.get("estimatedTotalLines") or 0),
                                "actionUrl": f"/runs/{input.run_id}",
                            }
                        ],
                        start_to_close_timeout=timedelta(minutes=2),
                        retry_policy=SLACK_RETRY,
                    )
                except Exception as slack_exc:
                    workflow.logger.warning(
                        "slack gate_a notification failed for run %s: %s",
                        input.run_id,
                        slack_exc,
                    )
                # Task 178: Email Gate A approval (Resend magic links).
                try:
                    plan = plan_result.get("plan") or {}
                    steps = plan.get("steps") or []
                    estimated_cost = sum(
                        float(s.get("estimatedCost") or s.get("estimated_cost") or 0.0)
                        for s in steps
                        if isinstance(s, dict)
                    )
                    if estimated_cost <= 0:
                        estimated_cost = 0.05

                    await workflow.execute_activity(
                        send_email_gate_notification_activity,
                        args=[
                            {
                                "org_id": input.org_id,
                                "run_id": input.run_id,
                                "title": input.title,
                                "planSummary": str(plan.get("summary") or ""),
                                "estimatedCost": estimated_cost,
                                "estimatedFiles": int(
                                    plan.get("estimatedTotalFiles")
                                    or plan.get("estimated_total_files")
                                    or 0
                                ),
                                "estimatedLines": int(
                                    plan.get("estimatedTotalLines")
                                    or plan.get("estimated_total_lines")
                                    or 0
                                ),
                            }
                        ],
                        start_to_close_timeout=timedelta(minutes=2),
                        retry_policy=SLACK_RETRY,
                    )
                except Exception as email_exc:
                    workflow.logger.warning(
                        "email gate_a notification failed for run %s: %s",
                        input.run_id,
                        email_exc,
                    )

                await workflow.wait_condition(
                    lambda: (
                        self._edit_request is not None
                        or self._decision is not None
                        or self._human_takeover_requested
                    )
                )
                if self._human_takeover_requested:
                    return await self._handle_human_takeover(input)
                if self._decision is not None:
                    break
                req, self._edit_request = self._edit_request, None
                assert req is not None
                await workflow.execute_activity(
                    update_run_status_activity,
                    args=[input.run_id, "plan_generating"],
                    start_to_close_timeout=timedelta(minutes=1),
                    retry_policy=DEFAULT_RETRY,
                )
                plan_result = await workflow.execute_activity(
                    regenerate_work_plan_activity,
                    args=[
                        input.run_id,
                        input.repo_id,
                        input.org_id,
                        input.title,
                        input.body,
                        req["instruction"],
                        req["user_id"],
                    ],
                    start_to_close_timeout=timedelta(minutes=5),
                    retry_policy=DEFAULT_RETRY,
                )
                # Loop back: Gate A re-runs on the regenerated plan.

            if self._decision == "approved":
                await workflow.execute_activity(
                    update_run_status_activity,
                    args=[input.run_id, "approved"],
                    start_to_close_timeout=timedelta(minutes=1),
                    retry_policy=DEFAULT_RETRY,
                )
                # Stage 5 (Tasks 82-83): sandbox provisioning.
                await workflow.execute_activity(
                    update_run_status_activity,
                    args=[input.run_id, "sandbox_provisioning"],
                    start_to_close_timeout=timedelta(minutes=1),
                    retry_policy=DEFAULT_RETRY,
                )
                sandbox_provisioning_started = True
                await workflow.execute_activity(
                    provision_sandbox_activity,
                    args=[input.run_id, input.repo_id, input.triggered_by_user_id],
                    start_to_close_timeout=timedelta(minutes=5),
                    retry_policy=DEFAULT_RETRY,
                )

                # Stage 6 (Tasks 84-86): agent execution loop.
                await workflow.execute_activity(
                    update_run_status_activity,
                    args=[input.run_id, "executing"],
                    start_to_close_timeout=timedelta(minutes=1),
                    retry_policy=DEFAULT_RETRY,
                )
                # Stage 8 (Tasks 91/92): a budget rejection pauses the run;
                # /resume-budget signals resume_budget and execution continues
                # from the completed-step count (no spend restart).
                completed_steps = 0
                clarification_answer: str | None = None
                while True:
                    try:
                        agent_result = await workflow.execute_activity(
                            execute_agent_loop_activity,
                            args=[
                                input.run_id,
                                input.repo_id,
                                input.org_id,
                                plan_result.get("plan") or {},
                                input.triggered_by_user_id,
                                completed_steps,
                                clarification_answer,
                            ],
                            start_to_close_timeout=timedelta(minutes=30),
                            heartbeat_timeout=timedelta(minutes=2),
                            # ponytail: upstream LLM 429s are routine — ride them out
                            retry_policy=RetryPolicy(
                                initial_interval=timedelta(seconds=15),
                                backoff_coefficient=2.0,
                                maximum_interval=timedelta(minutes=2),
                                maximum_attempts=4,
                            ),
                        )
                        if isinstance(agent_result, dict) and agent_result.get(
                            "clarifying_question"
                        ):
                            question = str(agent_result["clarifying_question"])[:500]
                            res = await self._handle_clarifying_question(input, question)
                            if isinstance(res, dict):
                                return res
                            clarification_answer = res
                            continue
                        break
                    except Exception as exc:
                        # temporalio wraps activity failures in ActivityError
                        # whose __cause__ is the typed ApplicationError raised
                        # inside the activity — unwrap before dispatching.
                        err: BaseException | None = exc
                        app_err = None
                        while err is not None:
                            if isinstance(err, ApplicationError) and err.type:
                                app_err = err
                                break
                            err = err.__cause__
                        if app_err is None:
                            raise
                        ea = app_err
                        if ea.type == "ByokProviderError":
                            # Task 163: tenant key rejected — clean terminal
                            # state with a user-facing error, never a crash.
                            # Retryable via retry_tests after fixing the key.
                            try:
                                await workflow.execute_activity(
                                    teardown_sandbox_activity,
                                    args=[input.run_id],
                                    start_to_close_timeout=timedelta(minutes=5),
                                    retry_policy=DEFAULT_RETRY,
                                )
                            except Exception:  # noqa: BLE001 - best-effort teardown
                                pass
                            await self._update_issue_comment(input, _COMMENT_BYOK_FAILED)
                            await workflow.execute_activity(
                                update_run_status_activity,
                                args=[input.run_id, "test_failed", str(ea.message)],
                                start_to_close_timeout=timedelta(minutes=1),
                                retry_policy=DEFAULT_RETRY,
                            )
                            await workflow.execute_activity(
                                record_run_event_activity,
                                args=[
                                    input.run_id,
                                    "byok_provider_error",
                                    f"BYOK Provider Error: {str(ea.message)[:300]}",
                                ],
                                start_to_close_timeout=timedelta(seconds=30),
                                retry_policy=DEFAULT_RETRY,
                            )
                            return {
                                "status": "test_failed",
                                "run_id": input.run_id,
                                "rejection_reason": str(ea.message)[:300],
                            }
                        if ea.type == "SandboxCommandTimeout":
                            # Task 93: fatal — tear down, then mark cancelled.
                            await workflow.execute_activity(
                                teardown_sandbox_activity,
                                args=[input.run_id],
                                start_to_close_timeout=timedelta(minutes=5),
                                retry_policy=DEFAULT_RETRY,
                            )
                            await self._update_issue_comment(input, _COMMENT_CANCELLED)
                            reason = f"Auto-killed: {ea.message}"
                            await workflow.execute_activity(
                                update_run_status_activity,
                                args=[input.run_id, "cancelled", f"Auto-killed: {ea.message}"],
                                start_to_close_timeout=timedelta(minutes=1),
                                retry_policy=DEFAULT_RETRY,
                            )
                            return {
                                "status": "cancelled",
                                "run_id": input.run_id,
                                "rejection_reason": reason,
                            }
                        if ea.type == "ClarifyingQuestionAsked":
                            # Task 193/194: agent blocked on ambiguity — pause for
                            # clarification, notify assignee, and resume on signal.
                            question = str(ea.message)[:500]
                            res = await self._handle_clarifying_question(input, question)
                            if isinstance(res, dict):
                                return res
                            clarification_answer = res
                            continue
                        if ea.type != "BudgetLimitExceeded" or self._decision != "approved":
                            raise
                        steps_done = int(str(ea.message).split("=")[1])
                        await self._update_issue_comment(input, _COMMENT_BUDGET_PAUSED)
                        await workflow.execute_activity(
                            update_run_status_activity,
                            args=[input.run_id, "paused_budget_exceeded"],
                            start_to_close_timeout=timedelta(minutes=1),
                            retry_policy=DEFAULT_RETRY,
                        )
                        # T91: dedicated pause event (beyond status_changed).
                        await workflow.execute_activity(
                            record_run_event_activity,
                            args=[
                                input.run_id,
                                "budget_paused",
                                f"Budget cap exceeded after {steps_done} completed step(s)",
                            ],
                            start_to_close_timeout=timedelta(seconds=30),
                            retry_policy=DEFAULT_RETRY,
                        )
                        # Task 91: PRD hard caps auto-pause AND alert — never a
                        # silent pause. Best-effort like the approval notify.
                        try:
                            await workflow.execute_activity(
                                send_in_app_notification_activity,
                                args=[
                                    {
                                        "user_id": input.triggered_by_user_id,
                                        "org_id": input.org_id,
                                        "type": "budget_exceeded",
                                        "title": "Run paused: budget exceeded",
                                        "message": (
                                            f'The agent hit the budget cap on "{input.title}" '
                                            f"after {steps_done} step(s). Raise the cap and "
                                            "resume to continue."
                                        ),
                                        "action_url": f"/runs/{input.run_id}",
                                    }
                                ],
                                start_to_close_timeout=timedelta(seconds=30),
                                retry_policy=DEFAULT_RETRY,
                            )
                        except Exception as notify_exc:
                            workflow.logger.warning(
                                "budget_exceeded notification failed for run %s: %s",
                                input.run_id,
                                notify_exc,
                            )
                        # Task 165: Slack halted alert (best-effort).
                        try:
                            await workflow.execute_activity(
                                send_slack_gate_notification_activity,
                                args=[
                                    {
                                        "org_id": input.org_id,
                                        "run_id": input.run_id,
                                        "kind": "halted",
                                        "title": input.title,
                                        "reason": (
                                            f"Budget cap exceeded after {steps_done} "
                                            "completed step(s). Raise the cap and resume."
                                        ),
                                        "actionUrl": f"/runs/{input.run_id}",
                                    }
                                ],
                                start_to_close_timeout=timedelta(minutes=2),
                                retry_policy=SLACK_RETRY,
                            )
                        except Exception as slack_exc:
                            workflow.logger.warning(
                                "slack halted notification failed for run %s: %s",
                                input.run_id,
                                slack_exc,
                            )
                        # Task 161: tear down sandbox compute while paused so
                        # idle containers don't burn money; reprovision on resume.
                        try:
                            await workflow.execute_activity(
                                teardown_sandbox_activity,
                                args=[input.run_id],
                                start_to_close_timeout=timedelta(minutes=5),
                                retry_policy=DEFAULT_RETRY,
                            )
                        except Exception:  # noqa: BLE001 - best-effort teardown
                            pass
                        # Task 162: wait up to 7 days for resume_run, human_takeover, or cancel.
                        # Zombie workflows exceeding 7 days time out to cancelled.
                        try:
                            await workflow.wait_condition(
                                lambda: (
                                    self._run_resumed
                                    or self._budget_resumed_by is not None
                                    or self._human_takeover_requested
                                    or self._cancel_requested
                                ),
                                timeout=timedelta(days=7),
                            )
                        except TimeoutError:
                            await self._update_issue_comment(input, _COMMENT_CANCELLED)
                            await workflow.execute_activity(
                                update_run_status_activity,
                                args=[
                                    input.run_id,
                                    "cancelled",
                                    "Workflow timed out after 7 days in "
                                    "paused_budget_exceeded state",
                                ],
                                start_to_close_timeout=timedelta(minutes=1),
                                retry_policy=DEFAULT_RETRY,
                            )
                            return {
                                "status": "cancelled",
                                "run_id": input.run_id,
                                "rejection_reason": (
                                    "Zombie workflow: paused_budget_exceeded timed out after 7 days"
                                ),
                            }

                        if self._cancel_requested:
                            await self._update_issue_comment(input, _COMMENT_CANCELLED)
                            await workflow.execute_activity(
                                update_run_status_activity,
                                args=[input.run_id, "cancelled", self._cancel_reason],
                                start_to_close_timeout=timedelta(minutes=1),
                                retry_policy=DEFAULT_RETRY,
                            )
                            return {
                                "status": "cancelled",
                                "run_id": input.run_id,
                                "rejection_reason": self._cancel_reason,
                            }

                        if self._human_takeover_requested:
                            return await self._handle_human_takeover(input)

                        completed_steps = steps_done
                        resumed_by = self._budget_resumed_by or "system"
                        # T92/T162: dedicated resume event.
                        await workflow.execute_activity(
                            record_run_event_activity,
                            args=[
                                input.run_id,
                                "budget_resumed",
                                f"Budget resumed by {resumed_by}; resuming from step {steps_done}",
                            ],
                            start_to_close_timeout=timedelta(seconds=30),
                            retry_policy=DEFAULT_RETRY,
                        )
                        self._run_resumed = False
                        self._budget_resumed_by = None

                        # Task 161/162: loop back to sandbox provisioning activity
                        await workflow.execute_activity(
                            update_run_status_activity,
                            args=[input.run_id, "sandbox_provisioning"],
                            start_to_close_timeout=timedelta(minutes=1),
                            retry_policy=DEFAULT_RETRY,
                        )
                        await workflow.execute_activity(
                            provision_sandbox_activity,
                            args=[
                                input.run_id,
                                input.repo_id,
                                self._decision_by or input.triggered_by_user_id,
                            ],
                            start_to_close_timeout=timedelta(minutes=5),
                            retry_policy=DEFAULT_RETRY,
                        )
                        await workflow.execute_activity(
                            update_run_status_activity,
                            args=[input.run_id, "executing"],
                            start_to_close_timeout=timedelta(minutes=1),
                            retry_policy=DEFAULT_RETRY,
                        )

                # Stage 7 (Tasks 87-90): Gate B — deterministic check of the
                # ACTUAL executed diff, not the plan.
                await workflow.execute_activity(
                    update_run_status_activity,
                    args=[input.run_id, "gate_b_checking"],
                    start_to_close_timeout=timedelta(minutes=1),
                    retry_policy=DEFAULT_RETRY,
                )
                diff = await workflow.execute_activity(
                    collect_sandbox_diff_activity,
                    args=[input.run_id],
                    start_to_close_timeout=timedelta(seconds=60),
                    retry_policy=DEFAULT_RETRY,
                )
                gate_inputs = await workflow.execute_activity(
                    get_gate_inputs_activity,
                    args=[input.repo_id, input.run_id],
                    start_to_close_timeout=timedelta(seconds=30),
                    retry_policy=DEFAULT_RETRY,
                )
                gb = evaluate_gate_b(
                    "\n".join(diff.get("changed_files") or []),
                    diff.get("shortstat", ""),
                    gate_inputs.get("no_go_zones") or [],
                    gate_inputs.get("max_files_changed"),
                    gate_inputs.get("max_lines_changed"),
                )
                if not gb.passed:
                    await self._update_issue_comment(input, _COMMENT_ROGUE)
                    await workflow.execute_activity(
                        persist_gate_b_rejection_activity,
                        args=[input.run_id, [v.as_dict() for v in gb.violations]],
                        start_to_close_timeout=timedelta(minutes=1),
                        retry_policy=DEFAULT_RETRY,
                    )
                    await workflow.execute_activity(
                        update_run_status_activity,
                        args=[input.run_id, "paused_rogue_agent_rollback"],
                        start_to_close_timeout=timedelta(minutes=1),
                        retry_policy=DEFAULT_RETRY,
                    )
                    if self._human_takeover_requested:
                        return await self._handle_human_takeover(input)
                    await workflow.execute_activity(
                        rogue_agent_rollback_activity,
                        args=[input.run_id, input.org_id],
                        start_to_close_timeout=timedelta(minutes=2),
                        retry_policy=DEFAULT_RETRY,
                    )
                    return {
                        "status": "paused_rogue_agent_rollback",
                        "run_id": input.run_id,
                        "gate_b_violations": [v.as_dict() for v in gb.violations],
                    }
                # T88: dedicated pass event (fail path has gate_b_rejected).
                await workflow.execute_activity(
                    record_run_event_activity,
                    args=[
                        input.run_id,
                        "gate_b_passed",
                        "Actual diff passed No-Go Zones + Blast Radius checks",
                    ],
                    start_to_close_timeout=timedelta(seconds=30),
                    retry_policy=DEFAULT_RETRY,
                )
                # Task 165: Slack Gate B approval (best-effort).
                try:
                    await workflow.execute_activity(
                        send_slack_gate_notification_activity,
                        args=[
                            {
                                "org_id": input.org_id,
                                "run_id": input.run_id,
                                "kind": "gate_b",
                                "title": input.title,
                                "changedFiles": list(diff.get("changed_files") or []),
                                "shortstat": str(diff.get("shortstat") or ""),
                                "actionUrl": f"/runs/{input.run_id}",
                            }
                        ],
                        start_to_close_timeout=timedelta(minutes=2),
                        retry_policy=SLACK_RETRY,
                    )
                except Exception as slack_exc:
                    workflow.logger.warning(
                        "slack gate_b notification failed for run %s: %s",
                        input.run_id,
                        slack_exc,
                    )

                # Stage 9 (Tasks 95-98): testing guardrail - run the repo's
                # configured test/lint commands in the sandbox; a failure pauses
                # the run at test_failed until a retry_tests signal arrives.
                await workflow.execute_activity(
                    update_run_status_activity,
                    args=[input.run_id, "testing"],
                    start_to_close_timeout=timedelta(minutes=1),
                    retry_policy=DEFAULT_RETRY,
                )
                while True:
                    try:
                        await workflow.execute_activity(
                            run_tests_activity,
                            args=[input.run_id],
                            start_to_close_timeout=timedelta(minutes=25),
                            retry_policy=DEFAULT_RETRY,
                        )
                        break
                    except Exception as exc:  # noqa: BLE001 - unwrap activity chain
                        err: BaseException | None = exc
                        app_err = None
                        while err is not None:
                            if isinstance(err, ApplicationError) and err.type:
                                app_err = err
                                break
                            err = err.__cause__
                        if app_err is None or app_err.type != "TestsFailed":
                            raise
                        await self._update_issue_comment(input, _COMMENT_TEST_FAILED)
                        await workflow.execute_activity(
                            update_run_status_activity,
                            args=[input.run_id, "test_failed", str(app_err.message)],
                            start_to_close_timeout=timedelta(minutes=1),
                            retry_policy=DEFAULT_RETRY,
                        )
                        # Task 100: test_failed is a teardown state — never hold
                        # a sandbox hostage while paused for a human retry.
                        await workflow.execute_activity(
                            teardown_sandbox_activity,
                            args=[input.run_id],
                            start_to_close_timeout=timedelta(minutes=5),
                            retry_policy=DEFAULT_RETRY,
                        )
                        # Task 165: Slack test-failure alert (best-effort).
                        try:
                            await workflow.execute_activity(
                                send_slack_gate_notification_activity,
                                args=[
                                    {
                                        "org_id": input.org_id,
                                        "run_id": input.run_id,
                                        "kind": "halted",
                                        "title": input.title,
                                        "reason": f"Tests failed: {str(app_err.message)[:500]}",
                                        "actionUrl": f"/runs/{input.run_id}",
                                    }
                                ],
                                start_to_close_timeout=timedelta(minutes=2),
                                retry_policy=SLACK_RETRY,
                            )
                        except Exception as slack_exc:
                            workflow.logger.warning(
                                "slack halted notification failed for run %s: %s",
                                input.run_id,
                                slack_exc,
                            )
                        # Recoverable only by a maintainer-driven retry or human takeover.
                        await workflow.wait_condition(
                            lambda: self._retry_tests_requested or self._human_takeover_requested
                        )
                        if self._human_takeover_requested:
                            return await self._handle_human_takeover(input)
                        self._retry_tests_requested = False
                        # Fresh sandbox — the old one was torn down above.
                        await workflow.execute_activity(
                            update_run_status_activity,
                            args=[input.run_id, "sandbox_provisioning"],
                            start_to_close_timeout=timedelta(minutes=1),
                            retry_policy=DEFAULT_RETRY,
                        )
                        await workflow.execute_activity(
                            provision_sandbox_activity,
                            args=[input.run_id, input.repo_id, self._decision_by],
                            start_to_close_timeout=timedelta(minutes=5),
                            retry_policy=DEFAULT_RETRY,
                        )
                        await workflow.execute_activity(
                            update_run_status_activity,
                            args=[input.run_id, "testing"],
                            start_to_close_timeout=timedelta(minutes=1),
                            retry_policy=DEFAULT_RETRY,
                        )

                # Stage 9b (Task 181): pre-flight reviewer agent.
                # Runs lightweight LLM-based review against style guides & standing rules.
                # Crucial: Non-blocking! If violations are found, or if the review times out
                # or hits an API error, log a warning and proceed with PR opening.
                review_findings: list[dict[str, Any]] = []
                try:
                    review_result = await workflow.execute_activity(
                        preflight_review_activity,
                        args=[input.run_id, input.repo_id, input.org_id],
                        start_to_close_timeout=timedelta(minutes=5),
                        retry_policy=DEFAULT_RETRY,
                    )
                    if isinstance(review_result, dict):
                        review_findings = review_result.get("findings") or []
                    elif isinstance(review_result, list):
                        review_findings = review_result
                except Exception as review_exc:
                    if sandbox_refusal_cause(review_exc):
                        raise
                    workflow.logger.warning(
                        "Pre-flight review failed for run %s: %s; opening PR anyway.",
                        input.run_id,
                        review_exc,
                    )

                # Stage 10 (Task 99): open the PR. Non-fatal on failure.
                if self._human_takeover_requested:
                    return await self._handle_human_takeover(input)

                await workflow.execute_activity(
                    update_run_status_activity,
                    args=[input.run_id, "pr_opening"],
                    start_to_close_timeout=timedelta(minutes=1),
                    retry_policy=DEFAULT_RETRY,
                )
                try:
                    pr_result = await workflow.execute_activity(
                        create_pr_activity,
                        args=[input.run_id, input.repo_id, review_findings],
                        start_to_close_timeout=timedelta(minutes=10),
                        retry_policy=DEFAULT_RETRY,
                    )
                    if pr_result.get("pr_url"):
                        # Task 99/101: the PR is actually open — record it.
                        self._pr_url = pr_result.get("pr_url")
                        await workflow.execute_activity(
                            update_run_status_activity,
                            args=[input.run_id, "pr_opened"],
                            start_to_close_timeout=timedelta(minutes=1),
                            retry_policy=DEFAULT_RETRY,
                        )
                except Exception as publish_exc:
                    if sandbox_refusal_cause(publish_exc):
                        raise
                    workflow.logger.warning(
                        "PR creation failed for run %s; completing without a PR.",
                        input.run_id,
                    )

                # Stage 5/10: sandbox teardown on completion path.
                await workflow.execute_activity(
                    update_run_status_activity,
                    args=[input.run_id, "sandbox_teardown"],
                    start_to_close_timeout=timedelta(minutes=1),
                    retry_policy=DEFAULT_RETRY,
                )
                await workflow.execute_activity(
                    teardown_sandbox_activity,
                    args=[input.run_id],
                    start_to_close_timeout=timedelta(minutes=5),
                    retry_policy=DEFAULT_RETRY,
                )
                await workflow.execute_activity(
                    update_run_status_activity,
                    args=[input.run_id, "completed"],
                    start_to_close_timeout=timedelta(minutes=1),
                    retry_policy=DEFAULT_RETRY,
                )
                # Task 168: terminal success — link the PR when one was opened.
                terminal_comment = _COMMENT_COMPLETED
                if self._pr_url:
                    terminal_comment = f"{terminal_comment}\n\nOpened PR: {self._pr_url}"
                await self._update_issue_comment(input, terminal_comment)

                if getattr(input, "ci_failure_id", None):
                    try:
                        await workflow.execute_activity(
                            update_ci_failure_status_activity,
                            args=[input.ci_failure_id, "resolved"],
                            start_to_close_timeout=timedelta(minutes=1),
                            retry_policy=DEFAULT_RETRY,
                        )
                    except Exception as ci_exc:  # noqa: BLE001
                        workflow.logger.warning(
                            "Failed to mark CI failure %s resolved: %s",
                            input.ci_failure_id,
                            ci_exc,
                        )
            else:
                await self._update_issue_comment(input, _COMMENT_REJECTED)
                await workflow.execute_activity(
                    update_run_status_activity,
                    args=[input.run_id, "rejected"],
                    start_to_close_timeout=timedelta(minutes=1),
                    retry_policy=DEFAULT_RETRY,
                )

            result = {
                "status": self._decision or "unknown",
                "run_id": input.run_id,
                "plan": plan_result.get("plan"),
                "decided_by": self._decision_by,
                "rejection_reason": self._reject_reason,
            }
            if self._decision == "approved":
                result["agent_summary"] = agent_result.get("summary")
            return result
        except (asyncio.CancelledError, TemporalCancelledError):
            # Task 94: cooperative cancellation — persist state and tear the
            # sandbox down before letting the workflow die.
            await self._update_issue_comment(input, _COMMENT_CANCELLED)
            try:
                await workflow.execute_activity(
                    update_run_status_activity,
                    args=[input.run_id, "cancelled", "Cancelled by user"],
                    start_to_close_timeout=timedelta(minutes=1),
                )
            except Exception:  # noqa: BLE001 - best-effort during cancellation
                pass
            try:
                await workflow.execute_activity(
                    teardown_sandbox_activity,
                    args=[input.run_id],
                    start_to_close_timeout=timedelta(minutes=5),
                )
            except Exception:  # noqa: BLE001 - best-effort during cancellation
                pass
            # Task 94: cancellation also removes any pushed branch / open PR.
            try:
                await workflow.execute_activity(
                    cleanup_run_branch_activity,
                    args=[input.run_id],
                    start_to_close_timeout=timedelta(minutes=2),
                )
            except Exception:  # noqa: BLE001 - best-effort during cancellation
                pass
            raise
        except Exception as exc:
            refusal = sandbox_refusal_cause(exc)
            if sandbox_provisioning_started:
                try:
                    await workflow.execute_activity(
                        teardown_sandbox_activity,
                        args=[input.run_id],
                        start_to_close_timeout=timedelta(minutes=2),
                        retry_policy=DEFAULT_RETRY,
                    )
                except Exception:
                    workflow.logger.warning("Sandbox cleanup failed for run %s", input.run_id)

            logger.error("RunWorkflow failed for run %s: %s", input.run_id, exc, exc_info=True)
            # Task 168: tell the issue the run died even if the failure is ours.
            await self._update_issue_comment(input, _COMMENT_FAILED)
            # Task 86: never leave runs.status stale at 'executing' — persist a
            # terminal state before surfacing the failure. Best-effort: if even
            # this write fails, re-raise with the original error intact.
            try:
                await workflow.execute_activity(
                    update_run_status_activity,
                    args=[
                        input.run_id,
                        "cancelled",
                        f"Failed: {refusal.message if refusal else str(exc)[:300]}",
                    ],
                    start_to_close_timeout=timedelta(minutes=1),
                )
            except Exception:  # noqa: BLE001
                pass
            if refusal:
                raise ApplicationError(
                    refusal.message, type=SANDBOX_REFUSAL, non_retryable=True
                ) from None
            raise ApplicationError(f"RunWorkflow failed: {exc}") from exc


async def start_run_workflow(
    client: Client,
    run_id: str,
    repo_id: str,
    org_id: str,
    title: str = "",
    body: str = "",
    triggered_by_user_id: str | None = None,
    issue_id: str | None = None,
    workflow_id: str | None = None,
    task_queue: str | None = None,
    id_reuse_policy: WorkflowIDReusePolicy | None = None,
) -> WorkflowHandle:
    """Dispatch RunWorkflow with collision-safe workflow ID."""
    wid = workflow_id or (f"run-issue-{issue_id}" if issue_id else f"run-{run_id}")
    tq = task_queue or getattr(settings, "TEMPORAL_TASK_QUEUE", "devorbyx-ingestion-queue")
    policy = (
        id_reuse_policy
        if id_reuse_policy is not None
        else (
            WorkflowIDReusePolicy.REJECT_DUPLICATE
            if issue_id
            else WorkflowIDReusePolicy.ALLOW_DUPLICATE_FAILED_ONLY
        )
    )

    payload = RunWorkflowInput(
        run_id=run_id,
        repo_id=repo_id,
        org_id=org_id,
        triggered_by_user_id=triggered_by_user_id,
        issue_id=issue_id,
        title=title,
        body=body,
    )
    try:
        return await client.start_workflow(
            RunWorkflow.run,
            payload,
            id=wid,
            task_queue=tq,
            id_reuse_policy=policy,
        )
    except WorkflowAlreadyStartedError:
        logger.info("Run workflow '%s' already active; returning handle.", wid)
        return client.get_workflow_handle(wid)
