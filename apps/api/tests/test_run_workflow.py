"""Epic 7 Stage 1 — RunWorkflow + plan activities (Tasks 67-71)."""

import asyncio
import json
import uuid
from datetime import UTC, datetime
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from temporalio import activity
from temporalio.client import WorkflowFailureError
from temporalio.exceptions import ApplicationError
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from app.activities.run_planning import (
    generate_work_plan_activity,
    run_workflow_input_from_dict,
    update_run_status_activity,
)
from app.schemas.run import (
    WorkPlanResult,
    WorkPlanRiskAssessment,
    WorkPlanStep,
)
from app.workflows.run_workflow import RunWorkflow, start_run_workflow

RUN_ID = str(uuid.uuid4())
REPO_ID = str(uuid.uuid4())
ORG_ID = str(uuid.uuid4())


def _mock_db(conn: AsyncMock) -> MagicMock:
    """Pool mock whose acquire() yields `conn` via async context manager."""
    pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__.return_value = conn
    ctx.__aexit__.return_value = False
    pool.acquire.return_value = ctx
    txn = AsyncMock()
    txn.__aenter__.return_value = None
    txn.__aexit__.return_value = False
    # Force .transaction to a MagicMock CM even when conn is AsyncMock
    # (AsyncMock().transaction() would return a bare coroutine).
    conn.transaction = MagicMock(return_value=txn)
    return pool


def _make_plan(summary: str = "Refactor auth module") -> WorkPlanResult:
    return WorkPlanResult(
        summary=summary,
        steps=[
            WorkPlanStep(id="s1", description="Update middleware", files_to_modify=["src/auth.ts"]),
            WorkPlanStep(id="s2", description="Add tests", files_to_modify=["tests/auth.test.ts"]),
        ],
        risk_assessment=WorkPlanRiskAssessment(
            blast_radius="low", modified_files_count=2, critical_files_count=0
        ),
        confidence=0.82,
        testing_strategy="Run vitest suite.",
        estimated_total_files=3,
        estimated_total_lines=140,
    )


def _camel_payload(summary: str = "Refactor auth module") -> dict:
    plan = _make_plan(summary)
    payload = plan.to_camel_payload()
    assert payload["testingStrategy"] == "Run vitest suite."
    assert payload["estimatedTotalFiles"] == 3
    assert set(payload.keys()) >= {
        "summary",
        "steps",
        "testingStrategy",
        "estimatedTotalFiles",
        "estimatedTotalLines",
    }
    return payload


def _mock_update(fail_on_status: str | None = None, track: list[str] | None = None):
    @activity.defn(name="update_run_status_activity")
    async def fn(run_id: str, status: str, rejection_reason: str | None = None):
        if fail_on_status and status == fail_on_status:
            raise ApplicationError(f"Run {run_id} not found", non_retryable=True)
        if track is not None:
            track.append(status)
        return {"run_id": run_id, "status": status}

    return fn


def _mock_generate():
    @activity.defn(name="generate_work_plan_activity")
    async def fn(*args, **kwargs):
        return {"run_id": RUN_ID, "plan": _camel_payload(), "model_name": "test-model"}

    return fn


def _mock_gate_inputs(no_go_zones=None):
    @activity.defn(name="get_gate_inputs_activity")
    async def _inner(repo_id: str, *args, **kwargs) -> dict:
        return {
            "no_go_zones": no_go_zones if no_go_zones is not None else [],
            "max_files_changed": None,
            "max_lines_changed": None,
        }

    return _inner


def _mock_persist_rejection(track: list | None = None):
    @activity.defn(name="persist_gate_a_rejection_activity")
    async def _inner(run_id: str, violations: list) -> dict:
        if track is not None:
            track.append(violations)
        return {"run_id": run_id, "persisted": len(violations)}

    return _inner


def _mock_notify(track: list | None = None):
    @activity.defn(name="send_in_app_notification_activity")
    async def inner(payload: dict):
        if track is not None:
            track.append(payload)
        return {"success": True}

    return inner


def _mock_record_event(track: list | None = None):
    @activity.defn(name="record_run_event_activity")
    async def inner(run_id: str, event_type: str, summary: str):
        if track is not None:
            track.append({"event_type": event_type, "summary": summary})
        return {"event_id": str(uuid.uuid4())}

    return inner


def _mock_provision():
    @activity.defn(name="provision_sandbox_activity")
    async def inner(run_id: str, repo_id: str, user_id: str | None):
        return {"sandbox_id": f"devorbyx-run-{run_id}", "provider": "docker"}

    return inner


def _mock_execute_loop(track: list | None = None):
    @activity.defn(name="execute_agent_loop_activity")
    async def inner(
        run_id: str,
        repo_id: str,
        org_id: str,
        plan_payload: dict,
        triggered_by_user_id: str | None = None,
        completed_steps: int = 0,
        clarification_answer: str | None = None,
    ):
        if track is not None:
            track.append(
                {
                    "run_id": run_id,
                    "plan_steps": len(plan_payload.get("steps", [])),
                    "completed_steps": completed_steps,
                }
            )
        return {"steps": completed_steps + 1, "summary": "did the thing"}

    return inner


def _mock_teardown():
    @activity.defn(name="teardown_sandbox_activity")
    async def inner(run_id: str):
        return {"torn_down": True, "sandbox_id": f"devorbyx-run-{run_id}"}

    return inner


def _mock_issue_comment_create():
    """Task 168: register create_issue_comment_activity (best-effort no-op)."""

    @activity.defn(name="create_issue_comment_activity")
    async def inner(run_id: str, repo_id: str, body: str, issue_number: int | None = None):
        return {"comment_id": 42, "html_url": "https://x/42"}

    return inner


def _mock_issue_comment_update():
    """Task 168: register update_issue_comment_activity (best-effort no-op)."""

    @activity.defn(name="update_issue_comment_activity")
    async def inner(run_id: str, repo_id: str, comment_id: int, body: str):
        return {"success": True, "comment_id": comment_id}

    return inner


def _mock_execute_loop_budget(calls: list | None = None):
    @activity.defn(name="execute_agent_loop_activity")
    async def inner(
        run_id: str,
        repo_id: str,
        org_id: str,
        plan_payload: dict,
        triggered_by_user_id: str | None = None,
        completed_steps: int = 0,
        clarification_answer: str | None = None,
    ):
        if calls is not None:
            calls.append(completed_steps)
        if completed_steps == 0:
            raise ApplicationError(
                "steps_completed=1", non_retryable=True, type="BudgetLimitExceeded"
            )
        return {"steps": 2, "summary": "resumed fine"}

    return inner


def _mock_execute_loop_timeout():
    @activity.defn(name="execute_agent_loop_activity")
    async def inner(*args, **kwargs):
        raise ApplicationError(
            "Command exceeded 3s: sleep 30", non_retryable=True, type="SandboxCommandTimeout"
        )

    return inner


def _mock_execute_loop_clarifying(
    question: str = "Does the user schema require a middle name field?",
    resumed_answers: list | None = None,
):
    @activity.defn(name="execute_agent_loop_activity")
    async def inner(
        run_id: str,
        repo_id: str,
        org_id: str,
        plan_payload: dict,
        triggered_by_user_id: str | None = None,
        completed_steps: int = 0,
        clarification_answer: str | None = None,
    ):
        if clarification_answer is not None:
            if resumed_answers is not None:
                resumed_answers.append(clarification_answer)
            return {"steps": completed_steps + 1, "summary": f"resumed with {clarification_answer}"}
        raise ApplicationError(question, non_retryable=True, type="ClarifyingQuestionAsked")

    return inner


def _mock_collect_diff(changed_files: list | None = None):
    @activity.defn(name="collect_sandbox_diff_activity")
    async def inner(run_id: str):
        return {
            "has_diff": True,
            "changed_files": changed_files or [],
            "shortstat": "",
        }

    return inner


def _mock_persist_gb(track: list | None = None):
    @activity.defn(name="persist_gate_b_rejection_activity")
    async def inner(run_id: str, violations: list):
        if track is not None:
            track.append(violations)
        return {"persisted": True, "violations": len(violations)}

    return inner


def _mock_rollback(track: list | None = None):
    @activity.defn(name="rogue_agent_rollback_activity")
    async def inner(run_id: str, org_id: str):
        if track is not None:
            track.append(run_id)
        return {"rolled_back": True, "torn_down": True, "run_id": run_id}

    return inner


def _mock_tests():
    @activity.defn(name="run_tests_activity")
    async def fn(run_id: str):
        return {"passed": True, "output": "ok"}

    return fn


def _mock_regen_never():
    """Regeneration that must never be called in single-decision flows."""

    @activity.defn(name="regenerate_work_plan_activity")
    async def _inner(*args, **kwargs):
        raise AssertionError("regenerate_work_plan_activity must not be called")

    return _inner


def _mock_regen(track: list | None = None):
    @activity.defn(name="regenerate_work_plan_activity")
    async def fn(
        run_id: str,
        repo_id: str,
        org_id: str,
        title: str,
        body: str,
        steering_instruction: str,
        editor_user_id: str,
    ):
        if track is not None:
            track.append({"steering": steering_instruction, "editor": editor_user_id})
        return {
            "run_id": run_id,
            "plan": _camel_payload("Steered plan"),
            "model_name": "test-model",
            "plan_edit_history": [],
        }

    return fn


def _mock_dispatch_takeover(track: list | None = None):
    @activity.defn(name="dispatch_takeover_notification_activity")
    async def fn(run_id: str, org_id: str, repo_id: str, user_id: str | None = None):
        res = {
            "notified_count": 2,
            "recipients": ["user-maintainer-1", "user-maintainer-2"],
            "summary": "Agent modified 3 files and successfully passed Gate B, but failed testing",
            "action_url": f"https://github.com/org/repo/compare/main...devorbit/run-{run_id}",
            "branch_name": f"devorbit/run-{run_id}",
        }
        if track is not None:
            track.append(res)
        return res

    return fn


def _mock_dispatch_clarification(track: list | None = None):
    @activity.defn(name="dispatch_clarification_notification_activity")
    async def fn(
        run_id: str,
        org_id: str,
        repo_id: str,
        question: str,
        triggered_by_user_id: str | None = None,
    ):
        res = {
            "status": "sent",
            "recipient_user_id": triggered_by_user_id or "user-assignee-1",
            "action_url": f"/runs/{run_id}",
            "notification_id": str(uuid.uuid4()),
        }
        if track is not None:
            track.append(
                {
                    "run_id": run_id,
                    "org_id": org_id,
                    "repo_id": repo_id,
                    "question": question,
                    "triggered_by_user_id": triggered_by_user_id,
                    **res,
                }
            )
        return res

    return fn


def _mock_slack_notify():
    """Tasks 165/178: Gate A/B Slack fan-out is best-effort; tests stub it sent."""

    @activity.defn(name="send_slack_gate_notification_activity")
    async def fn(payload: dict):
        return {"status": "sent"}

    return fn


def _mock_email_notify():
    """Tasks 165/178: Gate A email fan-out is best-effort; tests stub it sent."""

    @activity.defn(name="send_email_gate_notification_activity")
    async def fn(payload: dict):
        return {"status": "sent", "recipientCount": 1}

    return fn


# =============================================================================
# 1. Activity unit tests
# =============================================================================


@pytest.mark.asyncio
async def test_update_run_status_missing_row_raises():
    """UPDATE 0 → ApplicationError(non_retryable) so workflow fails loudly."""
    mock_conn = AsyncMock()
    mock_conn.execute.return_value = "UPDATE 0"
    mock_pool = _mock_db(mock_conn)

    with patch("app.activities.run_planning.get_db_pool", AsyncMock(return_value=mock_pool)):
        with pytest.raises(ApplicationError):
            await update_run_status_activity(RUN_ID, "plan_generating")


@pytest.mark.asyncio
async def test_generate_work_plan_activity_persists_and_backfills_testing_strategy():
    """Task 67: plan persisted to runs + event log; testingStrategy always populated."""
    mock_conn = AsyncMock()
    event_row = {
        "id": uuid.uuid4(),
        "run_id": uuid.UUID(RUN_ID),
        "org_id": uuid.UUID(ORG_ID),
        "repo_id": uuid.UUID(REPO_ID),
        "timestamp": datetime.now(UTC),
        "event_type": "plan_generated",
        "summary_text": "plan",
        "actor_id": None,
        "cost_delta": 0,
    }
    mock_conn.fetchrow.side_effect = [
        {  # repo lookup
            "full_name": "devorbyx/sample",
            "default_branch": "main",
            "description": None,
        },
        {  # emit_event scope resolution
            "repo_id": uuid.UUID(REPO_ID),
            "org_id": uuid.UUID(ORG_ID),
        },
        event_row,  # emit_event INSERT ... RETURNING
    ]
    mock_conn.execute.return_value = "UPDATE 1"
    mock_pool = _mock_db(mock_conn)

    fallback_plan = _make_plan()
    # Task 67: testing_strategy is validated at the LLM boundary (PlanValidationError);
    # activity persists whatever validated plan it receives.
    fallback_plan.testing_strategy = "Run pytest suite"
    meta = {
        "model": "gpt-4o-mini",
        "raw_content": "{}",
        "prompt_tokens": 10,
        "completion_tokens": 20,
    }

    with (
        patch("app.activities.run_planning.get_db_pool", AsyncMock(return_value=mock_pool)),
        patch(
            "app.activities.run_planning.generate_work_plan",
            AsyncMock(return_value=(fallback_plan, meta)),
        ),
        # Task 67: context builder + emit_event hit extra queries; stub the
        # event writer so the snapshot's event_id is deterministic here.
        patch(
            "app.activities.run_planning.emit_event",
            AsyncMock(return_value={"id": str(event_row["id"])}),
        ),
    ):
        out = await generate_work_plan_activity(
            RUN_ID, REPO_ID, ORG_ID, "Fix login bug", "Login 500s on empty email"
        )

    assert out["run_id"] == RUN_ID
    assert out["model_name"] == "gpt-4o-mini"
    assert out["plan"]["testingStrategy"] != ""
    # runs UPDATE + agent_event_logs INSERT + run_snapshots INSERT all hit DB
    assert mock_conn.execute.await_count >= 2
    # snapshot insert receives the event id returned by emit_event
    snapshot_calls = [
        c for c in mock_conn.execute.await_args_list if "run_snapshots" in str(c.args[0])
    ]
    assert snapshot_calls, "run_snapshots INSERT missing"
    assert snapshot_calls[0].args[1] == str(event_row["id"])


# =============================================================================
# 2. Workflow integration tests (time-skipping env, mocked activities)
# =============================================================================


def _mock_recipients():
    """Task 81 fan-out source; empty list keeps notify loop to the requester."""

    @activity.defn(name="get_maintainer_recipients_activity")
    async def fn(org_id: str):
        return []

    return fn


@pytest.mark.asyncio
async def test_workflow_approve_happy_path():
    """Generate plan → awaiting_approval → approve signal → approved."""
    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-run-tq-{uuid.uuid4()}"

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RunWorkflow],
            activities=[
                _mock_issue_comment_create(),
                _mock_issue_comment_update(),
                _mock_update(),
                _mock_generate(),
                _mock_record_event(),
                _mock_notify(),
                _mock_recipients(),
                _mock_provision(),
                _mock_execute_loop(),
                _mock_teardown(),
                _mock_collect_diff(),
                _mock_persist_gb(),
                _mock_rollback(),
                _mock_tests(),
                _mock_regen(),
                _mock_gate_inputs(),
                _mock_persist_rejection(),
            ],
        ):
            handle = await start_run_workflow(
                env.client,
                run_id=RUN_ID,
                repo_id=REPO_ID,
                org_id=ORG_ID,
                title="Fix login bug",
                body="500 on empty email",
                triggered_by_user_id=None,
                task_queue=task_queue,
            )
            await handle.signal("approve", "user-owner")
            result = await handle.result()

            assert result["status"] == "approved"
            assert result["decided_by"] == "user-owner"
            assert result["plan"]["summary"] == "Refactor auth module"


@pytest.mark.asyncio
async def test_workflow_reject_path_records_reason():
    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-run-tq-{uuid.uuid4()}"

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RunWorkflow],
            activities=[
                _mock_issue_comment_create(),
                _mock_issue_comment_update(),
                _mock_update(),
                _mock_generate(),
                _mock_record_event(),
                _mock_notify(),
                _mock_recipients(),
                _mock_provision(),
                _mock_execute_loop(),
                _mock_teardown(),
                _mock_collect_diff(),
                _mock_persist_gb(),
                _mock_rollback(),
                _mock_tests(),
                _mock_regen_never(),
                _mock_gate_inputs(),
                _mock_persist_rejection(),
            ],
        ):
            handle = await start_run_workflow(
                env.client,
                run_id=RUN_ID,
                repo_id=REPO_ID,
                org_id=ORG_ID,
                title="t",
                body="b",
                triggered_by_user_id=None,
                task_queue=task_queue,
            )
            await handle.signal("reject", args=["user-maintainer", "Too broad a change"])
            result = await handle.result()

            assert result["status"] == "rejected"
            assert result["decided_by"] == "user-maintainer"
            assert result["rejection_reason"] == "Too broad a change"


@pytest.mark.asyncio
async def test_workflow_steering_regenerates_before_decision():
    """edit_plan signal → regenerate activity → still awaiting → then approve."""
    regen_calls: list[dict] = []

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-run-tq-{uuid.uuid4()}"

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RunWorkflow],
            activities=[
                _mock_issue_comment_create(),
                _mock_issue_comment_update(),
                _mock_update(),
                _mock_generate(),
                _mock_record_event(),
                _mock_notify(),
                _mock_recipients(),
                _mock_provision(),
                _mock_execute_loop(),
                _mock_teardown(),
                _mock_collect_diff(),
                _mock_persist_gb(),
                _mock_rollback(),
                _mock_tests(),
                _mock_regen(regen_calls),
                _mock_gate_inputs(),
                _mock_persist_rejection(),
            ],
        ):
            handle = await start_run_workflow(
                env.client,
                run_id=RUN_ID,
                repo_id=REPO_ID,
                org_id=ORG_ID,
                title="t",
                body="b",
                triggered_by_user_id=None,
                task_queue=task_queue,
            )
            await handle.signal("edit_plan", args=["Skip the migration step", "user-contributor"])
            # Signals coalesce while the workflow is suspended; approve arriving
            # before the workflow observes the edit would legitimately skip
            # regeneration (approval closes the steering window). Wait until the
            # regen activity has actually recorded before deciding.
            for _ in range(100):
                if regen_calls:
                    break
                await asyncio.sleep(0.05)
            await handle.signal("approve", "user-maintainer")
            result = await handle.result()

            assert len(regen_calls) == 1
            assert regen_calls[0]["steering"] == "Skip the migration step"
            assert regen_calls[0]["editor"] == "user-contributor"
            assert result["status"] == "approved"


@pytest.mark.asyncio
async def test_workflow_first_signal_wins():
    """Reject then rapid approve → decision stays rejected."""
    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-run-tq-{uuid.uuid4()}"

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RunWorkflow],
            activities=[
                _mock_issue_comment_create(),
                _mock_issue_comment_update(),
                _mock_update(),
                _mock_generate(),
                _mock_record_event(),
                _mock_notify(),
                _mock_recipients(),
                _mock_provision(),
                _mock_execute_loop(),
                _mock_teardown(),
                _mock_collect_diff(),
                _mock_persist_gb(),
                _mock_rollback(),
                _mock_tests(),
                _mock_regen(),
                _mock_gate_inputs(),
                _mock_persist_rejection(),
            ],
        ):
            handle = await start_run_workflow(
                env.client,
                run_id=RUN_ID,
                repo_id=REPO_ID,
                org_id=ORG_ID,
                title="t",
                body="b",
                triggered_by_user_id=None,
                task_queue=task_queue,
            )
            await handle.signal("reject", args=["u1", "first"])
            await handle.signal("approve", "u2")
            result = await handle.result()

            assert result["status"] == "rejected"
            assert result["decided_by"] == "u1"


@pytest.mark.asyncio
async def test_workflow_missing_run_fails_with_application_error():
    """If the run row vanished mid-flight the workflow fails non-retryably."""
    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-run-tq-{uuid.uuid4()}"

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RunWorkflow],
            activities=[
                _mock_issue_comment_create(),
                _mock_issue_comment_update(),
                _mock_update(fail_on_status="awaiting_approval"),
                _mock_generate(),
                _mock_record_event(),
                _mock_notify(),
                _mock_recipients(),
                _mock_provision(),
                _mock_execute_loop(),
                _mock_teardown(),
                _mock_collect_diff(),
                _mock_persist_gb(),
                _mock_rollback(),
                _mock_tests(),
                _mock_regen(),
                _mock_gate_inputs(),
                _mock_persist_rejection(),
            ],
        ):
            with pytest.raises(WorkflowFailureError) as exc_info:
                handle = await start_run_workflow(
                    env.client,
                    run_id=RUN_ID,
                    repo_id=REPO_ID,
                    org_id=ORG_ID,
                    title="t",
                    body="b",
                    triggered_by_user_id=None,
                    task_queue=task_queue,
                )
                await handle.result()

            # Walk the cause chain: WorkflowFailureError → workflow's wrapping
            # ApplicationError → ActivityError → original ApplicationError.
            err = exc_info.value
            messages = []
            while err is not None:
                messages.append(getattr(err, "message", None) or str(err))
                err = err.__cause__
            assert any("not found" in m for m in messages), messages


# =============================================================================
# 3. Input coercion at TS/Python boundary
# =============================================================================


def test_input_coercion_accepts_camel_and_snake():
    camel = run_workflow_input_from_dict(
        {"runId": "r1", "repoId": "p1", "orgId": "o1", "title": "T", "body": "B"}
    )
    assert camel.run_id == "r1" and camel.repo_id == "p1"

    snake = run_workflow_input_from_dict({"run_id": "r2"})
    assert snake.run_id == "r2" and snake.title == ""

    assert json.dumps(camel.__dict__, default=str)


@pytest.mark.asyncio
async def test_workflow_gate_a_auto_reject_then_steering_recovery():
    """Task 75/76 — violating plan auto-rejects; steering re-gates before approval."""
    gate_config = {"zones": ["**"], "max_files": None, "max_lines": None}
    persisted: list[list] = []

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-run-tq-{uuid.uuid4()}"

        @activity.defn(name="get_gate_inputs_activity")
        async def mock_gate_inputs(repo_id: str, *args, **kwargs) -> dict:
            return {
                "no_go_zones": gate_config["zones"],
                "max_files_changed": gate_config["max_files"],
                "max_lines_changed": gate_config["max_lines"],
            }

        @activity.defn(name="persist_gate_a_rejection_activity")
        async def mock_persist(run_id: str, violations: list) -> dict:
            persisted.append(violations)
            return {"run_id": run_id, "persisted": len(violations)}

        statuses: list[str] = []
        transitions: list[tuple[str, str | None]] = []

        @activity.defn(name="update_run_status_activity")
        async def mock_update(run_id: str, status: str, rejection_reason: str | None = None):
            statuses.append(status)
            transitions.append((status, rejection_reason))
            return {"run_id": run_id, "status": status}

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RunWorkflow],
            activities=[
                _mock_issue_comment_create(),
                _mock_issue_comment_update(),
                mock_update,
                _mock_generate(),
                _mock_record_event(),
                _mock_notify(),
                _mock_recipients(),
                _mock_provision(),
                _mock_execute_loop(),
                _mock_teardown(),
                _mock_collect_diff(),
                _mock_persist_gb(),
                _mock_rollback(),
                _mock_tests(),
                _mock_regen(),
                mock_gate_inputs,
                mock_persist,
            ],
        ):
            handle = await start_run_workflow(
                env.client,
                run_id=RUN_ID,
                repo_id=REPO_ID,
                org_id=ORG_ID,
                title="t",
                body="b",
                triggered_by_user_id=None,
                task_queue=task_queue,
            )

            # Wait for the auto-rejection to land. The status write happens
            # before the violation persist, so wait for both before asserting.
            for _ in range(100):
                if "auto_rejected" in statuses and persisted:
                    break
                await asyncio.sleep(0.05)
            assert "auto_rejected" in statuses
            assert "awaiting_approval" not in statuses
            # T129: the status machine drove the full rejection sequence; the
            # violation detail is persisted via persist_gate_a_rejection_activity.
            first_reject_idx = statuses.index("auto_rejected")
            assert transitions[0][0] == "plan_generating"
            assert "gate_a_checking" in statuses[:first_reject_idx]
            assert transitions[first_reject_idx][0] == "auto_rejected"
            assert len(persisted) == 1
            codes = {v["code"] for v in persisted[0]}
            assert "no_go_zone" in codes

            # Steering regenerates; zone removed → gate passes → approval opens.
            gate_config["zones"] = []
            await handle.signal("edit_plan", args=["Drop the broad file edits.", "u1"])

            for _ in range(100):
                if "awaiting_approval" in statuses:
                    break
                await asyncio.sleep(0.05)
            assert "awaiting_approval" in statuses

            await handle.signal("approve", args=["user-owner"])
            result = await handle.result()
            assert result["status"] == "approved"


@pytest.mark.asyncio
async def test_workflow_gate_b_rogue_agent_rollback():
    """Gate B catches a plan-conformant diff that violates zones → rollback."""
    persisted: list = []
    rolled: list = []
    status_track: list[str] = []
    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-run-tq-{uuid.uuid4()}"

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RunWorkflow],
            activities=[
                _mock_issue_comment_create(),
                _mock_issue_comment_update(),
                _mock_update(track=status_track),
                _mock_generate(),
                _mock_record_event(),
                _mock_notify(),
                _mock_recipients(),
                _mock_provision(),
                _mock_execute_loop(),
                _mock_teardown(),
                _mock_collect_diff(changed_files=["secrets.txt"]),
                _mock_persist_gb(persisted),
                _mock_rollback(rolled),
                _mock_regen_never(),
                _mock_gate_inputs(no_go_zones=["secrets*"]),
                _mock_persist_rejection(),
            ],
        ):
            handle = await start_run_workflow(
                env.client,
                run_id=RUN_ID,
                repo_id=REPO_ID,
                org_id=ORG_ID,
                title="Add config",
                body="harmless plan",
                triggered_by_user_id=None,
                task_queue=task_queue,
            )
            await handle.signal("approve", "user-owner")
            result = await handle.result()

            assert result["status"] == "paused_rogue_agent_rollback"
            assert persisted, "Gate B rejection must be persisted"
            assert any(v.get("code") == "gate_b_no_go_zone" for v in persisted[0])
            assert rolled == [RUN_ID]
            # T130: the pause was driven through the status machine, not just
            # returned from result().
            assert "paused_rogue_agent_rollback" in status_track
            assert status_track[-1] == "paused_rogue_agent_rollback"


@pytest.mark.asyncio
async def test_workflow_clarifying_question_pause_then_resume():
    """Task 193 & 194: agent asks for help → sandbox torn down, status
    paused_awaiting_clarification, notification sent; human responds with signal,
    workflow resumes and completes."""
    status_track: list[str] = []
    torn: list[str] = []
    clarification_dispatches: list[dict] = []
    resumed_answers: list[str] = []

    def _mock_teardown_track():
        @activity.defn(name="teardown_sandbox_activity")
        async def inner(run_id: str):
            torn.append(run_id)
            return {"torn_down": True}

        return inner

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-run-tq-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RunWorkflow],
            activities=[
                _mock_issue_comment_create(),
                _mock_issue_comment_update(),
                _mock_update(track=status_track),
                _mock_generate(),
                _mock_record_event(),
                _mock_notify(),
                _mock_recipients(),
                _mock_provision(),
                _mock_execute_loop_clarifying(resumed_answers=resumed_answers),
                _mock_teardown_track(),
                _mock_dispatch_clarification(track=clarification_dispatches),
                _mock_slack_notify(),
                _mock_email_notify(),
                _mock_collect_diff(),
                _mock_persist_gb(),
                _mock_rollback(),
                _mock_tests(),
                _mock_gate_inputs(),
                _mock_persist_rejection(),
                _mock_regen_never(),
            ],
        ):
            handle = await start_run_workflow(
                env.client,
                run_id=RUN_ID,
                repo_id=REPO_ID,
                org_id=ORG_ID,
                title="Add field",
                body="ambiguous schema",
                triggered_by_user_id="user-123",
                task_queue=task_queue,
            )
            await handle.signal("approve", "user-owner")

            for _ in range(60):
                if "paused_awaiting_clarification" in status_track and clarification_dispatches:
                    break
                await asyncio.sleep(0.05)

            assert "paused_awaiting_clarification" in status_track
            assert RUN_ID in torn, "paused run must not hold sandbox compute"
            assert len(clarification_dispatches) == 1
            assert (
                clarification_dispatches[0]["question"]
                == "Does the user schema require a middle name field?"
            )
            assert clarification_dispatches[0]["triggered_by_user_id"] == "user-123"

            # Human assignee provides clarification answer via signal
            await handle.signal("clarification_provided", "Yes, middle name is optional string")
            result = await asyncio.wait_for(handle.result(), timeout=30)

            assert result["status"] == "approved"
            assert resumed_answers == ["Yes, middle name is optional string"]
            paused_idx = status_track.index("paused_awaiting_clarification")
            assert "executing" in status_track[paused_idx:]
            assert "approved" in status_track


@pytest.mark.asyncio
async def test_workflow_clarifying_question_7day_timeout():
    """Task 194: unresponded clarifying question times out after 7 days to cancelled."""
    status_track: list[str] = []

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-run-tq-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RunWorkflow],
            activities=[
                _mock_issue_comment_create(),
                _mock_issue_comment_update(),
                _mock_update(track=status_track),
                _mock_generate(),
                _mock_record_event(),
                _mock_notify(),
                _mock_recipients(),
                _mock_provision(),
                _mock_execute_loop_clarifying(),
                _mock_teardown(),
                _mock_dispatch_clarification(),
                _mock_slack_notify(),
                _mock_email_notify(),
                _mock_gate_inputs(),
                _mock_persist_rejection(),
                _mock_regen_never(),
            ],
        ):
            handle = await start_run_workflow(
                env.client,
                run_id=RUN_ID,
                repo_id=REPO_ID,
                org_id=ORG_ID,
                title="Add field",
                body="ambiguous schema",
                triggered_by_user_id=None,
                task_queue=task_queue,
            )
            await handle.signal("approve", "user-owner")

            for _ in range(60):
                if "paused_awaiting_clarification" in status_track:
                    break
                await asyncio.sleep(0.05)

            assert "paused_awaiting_clarification" in status_track

            # Fast-forward virtual time past the 7-day timeout
            await env.sleep(7 * 24 * 3600 + 1)
            result = await handle.result()

            assert result["status"] == "cancelled"
            assert "paused_awaiting_clarification timed out after 7 days" in (
                result.get("rejection_reason") or ""
            )
            assert status_track[-1] == "cancelled"


@pytest.mark.asyncio
async def test_workflow_clarifying_question_cancelled_by_signal():
    """Task 194: maintainer cancels run while waiting for clarification."""
    status_track: list[str] = []

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-run-tq-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RunWorkflow],
            activities=[
                _mock_issue_comment_create(),
                _mock_issue_comment_update(),
                _mock_update(track=status_track),
                _mock_generate(),
                _mock_record_event(),
                _mock_notify(),
                _mock_recipients(),
                _mock_provision(),
                _mock_execute_loop_clarifying(),
                _mock_teardown(),
                _mock_dispatch_clarification(),
                _mock_slack_notify(),
                _mock_email_notify(),
                _mock_gate_inputs(),
                _mock_persist_rejection(),
                _mock_regen_never(),
            ],
        ):
            handle = await start_run_workflow(
                env.client,
                run_id=RUN_ID,
                repo_id=REPO_ID,
                org_id=ORG_ID,
                title="Add field",
                body="ambiguous schema",
                triggered_by_user_id=None,
                task_queue=task_queue,
            )
            await handle.signal("approve", "user-owner")

            for _ in range(60):
                if "paused_awaiting_clarification" in status_track:
                    break
                await asyncio.sleep(0.05)

            assert "paused_awaiting_clarification" in status_track

            await handle.signal("cancel", "Not needed anymore")
            result = await handle.result()

            assert result["status"] == "cancelled"
            assert result["rejection_reason"] == "Not needed anymore"
            assert status_track[-1] == "cancelled"


@pytest.mark.asyncio
async def test_workflow_clarifying_question_max_attempts_takeover():
    """Task 193/194: exceeding MAX_CLARIFYING_QUESTIONS triggers human takeover."""
    status_track: list[str] = []

    def _mock_execute_loop_always_clarifying():
        @activity.defn(name="execute_agent_loop_activity")
        async def inner(*args, **kwargs):
            raise ApplicationError(
                "Still ambiguous question", non_retryable=True, type="ClarifyingQuestionAsked"
            )

        return inner

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-run-tq-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RunWorkflow],
            activities=[
                _mock_issue_comment_create(),
                _mock_issue_comment_update(),
                _mock_update(track=status_track),
                _mock_generate(),
                _mock_record_event(),
                _mock_notify(),
                _mock_recipients(),
                _mock_provision(),
                _mock_execute_loop_always_clarifying(),
                _mock_teardown(),
                _mock_dispatch_clarification(),
                _mock_slack_notify(),
                _mock_email_notify(),
                _mock_dispatch_takeover(),
                _mock_gate_inputs(),
                _mock_persist_rejection(),
                _mock_regen_never(),
            ],
        ):
            handle = await start_run_workflow(
                env.client,
                run_id=RUN_ID,
                repo_id=REPO_ID,
                org_id=ORG_ID,
                title="Add field",
                body="ambiguous schema",
                triggered_by_user_id=None,
                task_queue=task_queue,
            )
            await handle.signal("approve", "user-owner")

            # First clarifying attempt (1) -> pause
            for _ in range(60):
                if status_track.count("paused_awaiting_clarification") >= 1:
                    break
                await asyncio.sleep(0.05)
            await handle.signal("clarification_provided", "Answer 1")

            # Second clarifying attempt (2) -> pause
            for _ in range(60):
                if status_track.count("paused_awaiting_clarification") >= 2:
                    break
                await asyncio.sleep(0.05)
            await handle.signal("clarification_provided", "Answer 2")

            # Third clarifying attempt (3 >= MAX_CLARIFYING_QUESTIONS = 3) -> human takeover!
            result = await asyncio.wait_for(handle.result(), timeout=30)
            assert result["status"] == "human_takeover"
            assert "human_takeover" in status_track


@pytest.mark.asyncio
async def test_workflow_budget_pause_then_resume():
    """Task 91/92: budget pause is resumable; loop continues from saved count."""
    calls: list[int] = []
    status_track: list[str] = []
    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-run-tq-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RunWorkflow],
            activities=[
                _mock_issue_comment_create(),
                _mock_issue_comment_update(),
                _mock_update(track=status_track),
                _mock_generate(),
                _mock_record_event(),
                _mock_notify(),
                _mock_recipients(),
                _mock_provision(),
                _mock_execute_loop_budget(calls),
                _mock_teardown(),
                _mock_collect_diff(),
                _mock_persist_gb(),
                _mock_rollback(),
                _mock_tests(),
                _mock_gate_inputs(),
                _mock_persist_rejection(),
                _mock_regen_never(),
            ],
        ):
            await start_run_workflow(
                env.client,
                run_id=RUN_ID,
                repo_id=REPO_ID,
                org_id=ORG_ID,
                title="Budget test",
                body="body",
                triggered_by_user_id=None,
                task_queue=task_queue,
            )
            handle = env.client.get_workflow_handle(f"run-{RUN_ID}")
            await handle.signal("approve", "user-owner")
            # First LLM call raises BudgetLimitExceeded -> paused_budget_exceeded.
            for _ in range(60):
                if "paused_budget_exceeded" in status_track:
                    break
                await asyncio.sleep(0.1)
            # T131: the pause is a persisted status transition, not just an
            # in-memory workflow state.
            assert "paused_budget_exceeded" in status_track, (
                "budget pause must be written via update_run_status_activity"
            )
            assert calls and calls[0] == 0, "first attempt should start at 0"
            # Maintainer raises the cap -> workflow resumes from step 1.
            await handle.signal("resume_budget", "user-owner")
            result = await asyncio.wait_for(handle.result(), timeout=30)
            assert result["status"] == "approved"
            assert calls[-1] == 1, "resume must continue from completed_steps=1"
            assert "approved" in status_track


@pytest.mark.asyncio
async def test_workflow_suspended_animation_resume_run():
    """Task 162: The Suspended Animation Test.
    Trigger budget exhaustion exception. Assert sandbox is torn down and workflow is waiting.
    Advance time by 1 hour. Dispatch "resume_run" signal.
    Assert sandbox provisioning activity is called a second time and workflow proceeds
    to completion.
    """
    calls: list[int] = []
    status_track: list[str] = []
    torn_sandboxes: list[str] = []
    provision_calls: list[str] = []

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-run-tq-{uuid.uuid4()}"

        @activity.defn(name="teardown_sandbox_activity")
        async def mock_teardown(run_id: str):
            torn_sandboxes.append(run_id)
            return {"torn_down": True, "sandbox_id": f"devorbyx-run-{run_id}"}

        @activity.defn(name="provision_sandbox_activity")
        async def mock_provision(run_id: str, repo_id: str, user_id: str | None):
            provision_calls.append(run_id)
            return {"sandbox_id": f"devorbyx-run-{run_id}", "provider": "docker"}

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RunWorkflow],
            activities=[
                _mock_issue_comment_create(),
                _mock_issue_comment_update(),
                _mock_update(track=status_track),
                _mock_generate(),
                _mock_record_event(),
                _mock_notify(),
                _mock_recipients(),
                mock_provision,
                _mock_execute_loop_budget(calls),
                mock_teardown,
                _mock_collect_diff(),
                _mock_persist_gb(),
                _mock_rollback(),
                _mock_tests(),
                _mock_gate_inputs(),
                _mock_persist_rejection(),
                _mock_regen_never(),
            ],
        ):
            await start_run_workflow(
                env.client,
                run_id=RUN_ID,
                repo_id=REPO_ID,
                org_id=ORG_ID,
                title="Suspended Animation test",
                body="body",
                triggered_by_user_id="user-123",
                task_queue=task_queue,
            )
            handle = env.client.get_workflow_handle(f"run-{RUN_ID}")
            await handle.signal("approve", "user-owner")

            for _ in range(100):
                if "paused_budget_exceeded" in status_track and torn_sandboxes:
                    break
                await asyncio.sleep(0.05)

            assert "paused_budget_exceeded" in status_track
            assert len(torn_sandboxes) >= 1
            assert len(provision_calls) == 1

            # Advance time by 1 hour (3600s)
            await env.sleep(3600)
            assert status_track[-1] == "paused_budget_exceeded"

            # Dispatch resume_run signal (Task 162)
            await handle.signal("resume_run", "user-owner")

            result = await asyncio.wait_for(handle.result(), timeout=30)
            assert result["status"] == "approved"
            assert len(provision_calls) == 2
            assert calls[-1] == 1


@pytest.mark.asyncio
async def test_workflow_zombie_timeout_after_7_days():
    """Task 162: Workflows paused for budget exhaustion auto-terminate after 7 days."""
    calls: list[int] = []
    status_track: list[str] = []
    torn_sandboxes: list[str] = []

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-run-tq-{uuid.uuid4()}"

        @activity.defn(name="teardown_sandbox_activity")
        async def mock_teardown(run_id: str):
            torn_sandboxes.append(run_id)
            return {"torn_down": True}

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RunWorkflow],
            activities=[
                _mock_issue_comment_create(),
                _mock_issue_comment_update(),
                _mock_update(track=status_track),
                _mock_generate(),
                _mock_record_event(),
                _mock_notify(),
                _mock_recipients(),
                _mock_provision(),
                _mock_execute_loop_budget(calls),
                mock_teardown,
                _mock_collect_diff(),
                _mock_persist_gb(),
                _mock_rollback(),
                _mock_tests(),
                _mock_gate_inputs(),
                _mock_persist_rejection(),
                _mock_regen_never(),
            ],
        ):
            await start_run_workflow(
                env.client,
                run_id=RUN_ID,
                repo_id=REPO_ID,
                org_id=ORG_ID,
                title="Zombie test",
                body="body",
                triggered_by_user_id="user-123",
                task_queue=task_queue,
            )
            handle = env.client.get_workflow_handle(f"run-{RUN_ID}")
            await handle.signal("approve", "user-owner")

            for _ in range(100):
                if "paused_budget_exceeded" in status_track and torn_sandboxes:
                    break
                await asyncio.sleep(0.05)

            assert "paused_budget_exceeded" in status_track
            assert len(torn_sandboxes) >= 1

            # Fast-forward virtual time past the 7-day zombie timeout
            await env.sleep(7 * 24 * 3600 + 1)
            result = await handle.result()
            assert result["status"] == "cancelled"
            assert "Zombie workflow" in (result.get("rejection_reason") or "")
            assert status_track[-1] == "cancelled"


@pytest.mark.asyncio
async def test_workflow_budget_pause_cancelled_by_signal():
    """Task 162: Maintainer cancels a budget-paused run via cancel signal."""
    calls: list[int] = []
    status_track: list[str] = []

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-run-tq-{uuid.uuid4()}"

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RunWorkflow],
            activities=[
                _mock_issue_comment_create(),
                _mock_issue_comment_update(),
                _mock_update(track=status_track),
                _mock_generate(),
                _mock_record_event(),
                _mock_notify(),
                _mock_recipients(),
                _mock_provision(),
                _mock_execute_loop_budget(calls),
                _mock_teardown(),
                _mock_collect_diff(),
                _mock_persist_gb(),
                _mock_rollback(),
                _mock_tests(),
                _mock_gate_inputs(),
                _mock_persist_rejection(),
                _mock_regen_never(),
            ],
        ):
            await start_run_workflow(
                env.client,
                run_id=RUN_ID,
                repo_id=REPO_ID,
                org_id=ORG_ID,
                title="Cancel test",
                body="body",
                triggered_by_user_id="user-123",
                task_queue=task_queue,
            )
            handle = env.client.get_workflow_handle(f"run-{RUN_ID}")
            await handle.signal("approve", "user-owner")

            for _ in range(60):
                if "paused_budget_exceeded" in status_track:
                    break
                await asyncio.sleep(0.1)

            assert "paused_budget_exceeded" in status_track

            await handle.signal("cancel", "Cancelled by maintainer")
            result = await asyncio.wait_for(handle.result(), timeout=30)
            assert result["status"] == "cancelled"
            assert result["rejection_reason"] == "Cancelled by maintainer"
            assert status_track[-1] == "cancelled"


@pytest.mark.asyncio
async def test_workflow_command_timeout_kills_run():
    """Task 93: a hanging command tears the sandbox down and ends the run."""
    torn: list[str] = []
    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-run-tq-{uuid.uuid4()}"

        @activity.defn(name="teardown_sandbox_activity")
        async def mock_teardown(run_id: str):
            torn.append(run_id)
            return {"torn_down": True}

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RunWorkflow],
            activities=[
                _mock_issue_comment_create(),
                _mock_issue_comment_update(),
                _mock_update(),
                _mock_generate(),
                _mock_record_event(),
                _mock_notify(),
                _mock_recipients(),
                _mock_provision(),
                _mock_execute_loop_timeout(),
                mock_teardown,
                _mock_collect_diff(),
                _mock_persist_gb(),
                _mock_rollback(),
                _mock_tests(),
                _mock_gate_inputs(),
                _mock_persist_rejection(),
                _mock_regen_never(),
            ],
        ):
            await start_run_workflow(
                env.client,
                run_id=RUN_ID,
                repo_id=REPO_ID,
                org_id=ORG_ID,
                title="Timeout test",
                body="body",
                triggered_by_user_id=None,
                task_queue=task_queue,
            )
            handle = env.client.get_workflow_handle(f"run-{RUN_ID}")
            await handle.signal("approve", "user-owner")
            result = await asyncio.wait_for(handle.result(), timeout=30)
            assert result["status"] == "cancelled"
            assert "Auto-killed" in (result.get("rejection_reason") or "")
            assert torn == [RUN_ID], "sandbox must be torn down on timeout kill"


@pytest.mark.asyncio
async def test_workflow_human_takeover_from_test_failed_preserves_branch():
    """Task 143: The Handoff Preservation Test.

    When tests fail, maintainer initiates human_takeover.
    Assert teardown_sandbox_activity is called, branch deletion is called 0 times,
    and DB status transitions to human_takeover.
    """
    torn_sandboxes: list[str] = []
    deleted_branches: list[str] = []
    status_track: list[str] = []
    event_track: list[dict] = []

    @activity.defn(name="teardown_sandbox_activity")
    async def mock_teardown(run_id: str):
        torn_sandboxes.append(run_id)
        return {"torn_down": True, "sandbox_id": f"devorbyx-run-{run_id}"}

    @activity.defn(name="cleanup_run_branch_activity")
    async def mock_cleanup_branch(run_id: str):
        deleted_branches.append(run_id)
        return {"cleaned": True}

    @activity.defn(name="run_tests_activity")
    async def mock_fail_tests(run_id: str):
        raise ApplicationError(
            "Test suite failed (1 failed, 12 passed)",
            non_retryable=True,
            type="TestsFailed",
        )

    takeover_track: list[dict] = []

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-run-tq-{uuid.uuid4()}"

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RunWorkflow],
            activities=[
                _mock_issue_comment_create(),
                _mock_issue_comment_update(),
                _mock_update(track=status_track),
                _mock_generate(),
                _mock_record_event(track=event_track),
                _mock_notify(),
                _mock_recipients(),
                _mock_provision(),
                _mock_execute_loop(),
                mock_teardown,
                mock_cleanup_branch,
                _mock_collect_diff(),
                _mock_persist_gb(),
                _mock_rollback(),
                mock_fail_tests,
                _mock_gate_inputs(),
                _mock_persist_rejection(),
                _mock_regen_never(),
                _mock_dispatch_takeover(track=takeover_track),
            ],
        ):
            await start_run_workflow(
                env.client,
                run_id=RUN_ID,
                repo_id=REPO_ID,
                org_id=ORG_ID,
                title="Handoff preservation test",
                body="body",
                triggered_by_user_id=None,
                task_queue=task_queue,
            )
            handle = env.client.get_workflow_handle(f"run-{RUN_ID}")
            await handle.signal("approve", "user-owner")

            # Wait until the run reaches test_failed pause
            for _ in range(60):
                if "test_failed" in status_track:
                    break
                await asyncio.sleep(0.1)

            assert "test_failed" in status_track

            # Maintainer initiates soft handoff takeover
            await handle.signal("human_takeover", "user-maintainer")
            result = await asyncio.wait_for(handle.result(), timeout=30)

            # Assertions:
            # 1. Terminal status is human_takeover
            assert result["status"] == "human_takeover"
            assert result["decided_by"] == "user-maintainer"
            assert "human_takeover" in status_track
            assert status_track[-1] == "human_takeover"

            # 2. Teardown sandbox was executed
            assert RUN_ID in torn_sandboxes

            # 3. Crucial: Branch deletion activity was called exactly ZERO times
            assert len(deleted_branches) == 0, (
                f"Branch deletion must not be called on takeover, "
                f"called {len(deleted_branches)} times"
            )

            # 4. Dedicated event was logged
            assert any(e["event_type"] == "human_takeover_initiated" for e in event_track)

            # 5. Task 145: Takeover notification dispatched to maintainers
            assert len(takeover_track) == 1
            assert takeover_track[0]["notified_count"] == 2
            assert "devorbit/run-" in takeover_track[0]["action_url"]
            assert result["branch_name"] == f"devorbit/run-{RUN_ID}"
            assert (
                result["action_url"]
                == f"https://github.com/org/repo/compare/main...devorbit/run-{RUN_ID}"
            )


@pytest.mark.asyncio
async def test_workflow_human_takeover_from_budget_pause_preserves_branch():
    """Task 143: Human takeover from budget-exceeded pause preserves branch and halts compute."""
    torn_sandboxes: list[str] = []
    deleted_branches: list[str] = []
    status_track: list[str] = []
    calls: list[int] = []
    takeover_track: list[dict] = []

    @activity.defn(name="teardown_sandbox_activity")
    async def mock_teardown(run_id: str):
        torn_sandboxes.append(run_id)
        return {"torn_down": True, "sandbox_id": f"devorbyx-run-{run_id}"}

    @activity.defn(name="cleanup_run_branch_activity")
    async def mock_cleanup_branch(run_id: str):
        deleted_branches.append(run_id)
        return {"cleaned": True}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-run-tq-{uuid.uuid4()}"

        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RunWorkflow],
            activities=[
                _mock_issue_comment_create(),
                _mock_issue_comment_update(),
                _mock_update(track=status_track),
                _mock_generate(),
                _mock_record_event(),
                _mock_notify(),
                _mock_recipients(),
                _mock_provision(),
                _mock_execute_loop_budget(calls),
                mock_teardown,
                mock_cleanup_branch,
                _mock_collect_diff(),
                _mock_persist_gb(),
                _mock_rollback(),
                _mock_tests(),
                _mock_gate_inputs(),
                _mock_persist_rejection(),
                _mock_regen_never(),
                _mock_dispatch_takeover(track=takeover_track),
            ],
        ):
            await start_run_workflow(
                env.client,
                run_id=RUN_ID,
                repo_id=REPO_ID,
                org_id=ORG_ID,
                title="Budget takeover test",
                body="body",
                triggered_by_user_id=None,
                task_queue=task_queue,
            )
            handle = env.client.get_workflow_handle(f"run-{RUN_ID}")
            await handle.signal("approve", "user-owner")

            for _ in range(60):
                if "paused_budget_exceeded" in status_track:
                    break
                await asyncio.sleep(0.1)

            assert "paused_budget_exceeded" in status_track

            # Maintainer takes over instead of raising budget
            await handle.signal("human_takeover", "user-maintainer")
            result = await asyncio.wait_for(handle.result(), timeout=30)

            assert result["status"] == "human_takeover"
            assert RUN_ID in torn_sandboxes
            assert len(deleted_branches) == 0
            assert status_track[-1] == "human_takeover"
            assert len(takeover_track) == 1
            assert takeover_track[0]["notified_count"] == 2


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "refused_activity",
    ["provision_sandbox_activity", "preflight_review_activity", "create_pr_activity"],
)
async def test_sandbox_refusal_is_terminal_and_tears_down(monkeypatch, refused_activity):
    from app.workflows import run_workflow as module

    workflow_instance = RunWorkflow()
    await workflow_instance.approve("approver")
    calls = []
    refusal = ApplicationError(
        "Sandbox execution refused.", type="SandboxExecutionRefused", non_retryable=True
    )

    async def execute(fn, *, args, retry_policy=None, **kwargs):
        name = fn.__name__
        calls.append((name, args))
        if name == refused_activity:
            assert refusal.type in retry_policy.non_retryable_error_types
            raise RuntimeError("activity failure") from refusal
        if name == "generate_work_plan_activity":
            return {"plan": _camel_payload()}
        return {}

    monkeypatch.setattr(module.workflow, "execute_activity", execute)
    monkeypatch.setattr(module.workflow, "wait_condition", AsyncMock())
    monkeypatch.setattr(module.workflow, "now", lambda: datetime.now(UTC))

    with pytest.raises(ApplicationError, match="Sandbox execution refused") as exc:
        await workflow_instance.run({"run_id": RUN_ID, "repo_id": REPO_ID, "org_id": ORG_ID})

    assert exc.value.type == refusal.type
    assert exc.value.non_retryable
    assert sum(name == refused_activity for name, _ in calls) == 1
    assert ("teardown_sandbox_activity", [RUN_ID]) in calls
    assert calls[-1] == (
        "update_run_status_activity",
        [RUN_ID, "cancelled", "Failed: Sandbox execution refused."],
    )
