"""Task 168 — GitHub issue comment activities + Ghost Issue handling.

Unit tests cover the two outbound activities against mocked GitHub HTTP and a
Temporal workflow-level "Ghost Issue" test: the sticky comment is created, a
mid-run update hits a 404 (issue deleted/locked), and the run still completes.

Ghost Issue Test premise (from the task brief): create_issue_comment_activity
succeeds; update_issue_comment_activity returns 404. The workflow must treat
that as a warning, ignore it, and proceed to its next step without failing.
"""

import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from app.activities.github_comment_activities import (
    create_issue_comment_activity,
    update_issue_comment_activity,
)
from app.workflows.run_workflow import RunWorkflow, start_run_workflow

RUN_ID = str(uuid.uuid4())
REPO_ID = str(uuid.uuid4())
ORG_ID = str(uuid.uuid4())
ISSUE_ID = str(uuid.uuid4())


class _FakeResponse:
    def __init__(self, status_code: int, payload: dict | None = None, text: str = ""):
        self.status_code = status_code
        self._payload = payload or {}
        self.text = text

    def json(self):
        return self._payload


def _mock_db_pool(context_rows: list[dict]) -> MagicMock:
    """get_db_pool() returns a pool whose single fetchrow is context_rows."""
    conn = AsyncMock()

    async def _fetchrow(*_a, **_k):
        return context_rows[0] if context_rows else None

    conn.fetchrow.side_effect = _fetchrow
    conn.execute.return_value = "UPDATE 1"

    # MagicMock pool: acquire() returns ctx directly (AsyncMock on an AsyncMock
    # would return a coroutine that `async with` cannot await).
    pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__.return_value = conn
    ctx.__aexit__.return_value = False
    pool.acquire.return_value = ctx
    return pool


def _comment_context_row(**overrides) -> dict:
    row = {
        "full_name": "devorbyx/sample",
        "github_installation_id": "123456",
        "org_slug": "devorbyx",
        "github_issue_number": 7,
    }
    row.update(overrides)
    return row


def _mock_db_pool_patch(mock_pool: MagicMock) -> MagicMock:
    """Compact patch() for the activity module's get_db_pool (shortens lines)."""
    return patch(
        "app.activities.github_comment_activities.get_db_pool",
        AsyncMock(return_value=mock_pool),
    )


# =============================================================================
# 1. Activity unit tests
# =============================================================================


@pytest.mark.asyncio
async def test_create_issue_comment_activity_returns_comment_id():
    """POST succeeds → comment_id returned and body carries the dashboard link."""
    mock_pool = _mock_db_pool([_comment_context_row()])

    client = AsyncMock()
    client.__aenter__.return_value = client
    client.post.return_value = _FakeResponse(201, {"id": 99, "html_url": "https://x/99"})

    with (
        _mock_db_pool_patch(mock_pool),
        patch(
            "app.activities.github_comment_activities.get_installation_access_token",
            AsyncMock(return_value="ghs_token"),
        ),
        patch("httpx.AsyncClient", return_value=client),
    ):
        result = await create_issue_comment_activity(RUN_ID, REPO_ID, "🤖 picked up")

    assert result["comment_id"] == 99
    # The activity appends the live-run dashboard hyperlink automatically.
    assert "dashboard" in client.post.call_args.kwargs["json"]["body"]
    assert client.post.call_args.args[0] == (
        "https://api.github.com/repos/devorbyx/sample/issues/7/comments"
    )


@pytest.mark.asyncio
async def test_create_issue_comment_skips_run_without_issue():
    """Runs not tied to a GitHub issue resolve no issue_number → skip, no HTTP."""
    mock_pool = _mock_db_pool([_comment_context_row(github_issue_number=None)])

    with (
        _mock_db_pool_patch(mock_pool),
        patch(
            "app.activities.github_comment_activities.get_installation_access_token",
            AsyncMock(return_value="ghs_token"),
        ) as token,
    ):
        result = await create_issue_comment_activity(RUN_ID, REPO_ID, "body")

    assert result["skipped"] is True
    token.assert_not_awaited()


@pytest.mark.asyncio
async def test_update_issue_comment_ghost_issue_404_is_swallowed():
    """404 (issue deleted mid-run) → warn + skip, never raise."""
    mock_pool = _mock_db_pool([_comment_context_row()])
    client = AsyncMock()
    client.__aenter__.return_value = client
    client.patch.return_value = _FakeResponse(404, text="Not Found")

    with (
        _mock_db_pool_patch(mock_pool),
        patch(
            "app.activities.github_comment_activities.get_installation_access_token",
            AsyncMock(return_value="ghs_token"),
        ),
        patch("httpx.AsyncClient", return_value=client),
    ):
        result = await update_issue_comment_activity(RUN_ID, REPO_ID, 99, "⏸️ awaiting")

    assert result["skipped"] is True
    assert result["reason"].startswith("HTTP 404")


@pytest.mark.asyncio
async def test_update_issue_comment_403_locked_issue_is_swallowed():
    """403 (issue locked) → warn + skip, never raise."""
    mock_pool = _mock_db_pool([_comment_context_row()])
    client = AsyncMock()
    client.__aenter__.return_value = client
    client.patch.return_value = _FakeResponse(403, text="locked")

    with (
        _mock_db_pool_patch(mock_pool),
        patch(
            "app.activities.github_comment_activities.get_installation_access_token",
            AsyncMock(return_value="ghs_token"),
        ),
        patch("httpx.AsyncClient", return_value=client),
    ):
        result = await update_issue_comment_activity(RUN_ID, REPO_ID, 99, "body")

    assert result["skipped"] is True


@pytest.mark.asyncio
async def test_update_issue_comment_network_error_does_not_raise():
    """TransportException mid-PATCH → skip, never raise."""
    mock_pool = _mock_db_pool([_comment_context_row()])
    client = AsyncMock()
    client.__aenter__.return_value = client
    client.patch.side_effect = RuntimeError("boom")

    with (
        _mock_db_pool_patch(mock_pool),
        patch(
            "app.activities.github_comment_activities.get_installation_access_token",
            AsyncMock(return_value="ghs_token"),
        ),
        patch("httpx.AsyncClient", return_value=client),
    ):
        result = await update_issue_comment_activity(RUN_ID, REPO_ID, 99, "body")

    assert result["skipped"] is True
    assert "network error" in result["reason"]


# =============================================================================
# 2. Ghost Issue workflow test
# =============================================================================

from app.schemas.run import (  # noqa: E402
    WorkPlanResult,
    WorkPlanRiskAssessment,
    WorkPlanStep,
)


def _make_plan() -> WorkPlanResult:
    return WorkPlanResult(
        summary="Refactor auth module",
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


def _camel_payload() -> dict:
    return _make_plan().to_camel_payload()


def _ghost_comment_activities(created: list, updated: list):
    """Mock comment activities: create succeeds once, update always 404s."""
    from temporalio import activity

    @activity.defn(name="create_issue_comment_activity")
    async def create_act(run_id: str, repo_id: str, body: str):
        created.append(body)
        return {"comment_id": 42, "html_url": "https://x/42"}

    @activity.defn(name="update_issue_comment_activity")
    async def update_act(run_id: str, repo_id: str, comment_id: int, body: str):
        updated.append(body)
        return {
            "skipped": True,
            "reason": "HTTP 404: issue deleted mid-run (ghost issue)",
        }

    return create_act, update_act


def _mock_update(track: list | None = None):
    from temporalio import activity

    @activity.defn(name="update_run_status_activity")
    async def fn(run_id: str, status: str, rejection_reason: str | None = None):
        if track is not None:
            track.append(status)
        return {"run_id": run_id, "status": status}

    return fn


def _mock_generate():
    from temporalio import activity

    @activity.defn(name="generate_work_plan_activity")
    async def fn(*args, **kwargs):
        return {"run_id": RUN_ID, "plan": _camel_payload(), "model_name": "test-model"}

    return fn


def _mock_gate_inputs():
    from temporalio import activity

    @activity.defn(name="get_gate_inputs_activity")
    async def _inner(repo_id: str, *args, **kwargs):
        return {"no_go_zones": [], "max_files_changed": None, "max_lines_changed": None}

    return _inner


def _mock_persist_rejection():
    from temporalio import activity

    @activity.defn(name="persist_gate_a_rejection_activity")
    async def _inner(run_id: str, violations: list):
        return {"run_id": run_id, "persisted": len(violations)}

    return _inner


def _mock_notify():
    from temporalio import activity

    @activity.defn(name="send_in_app_notification_activity")
    async def inner(payload: dict):
        return {"success": True}

    return inner


def _mock_recipients():
    from temporalio import activity

    @activity.defn(name="get_maintainer_recipients_activity")
    async def inner(org_id: str) -> list[str]:
        return ["user-owner-1"]

    return inner


def _mock_record_event(track: list | None = None):
    from temporalio import activity

    @activity.defn(name="record_run_event_activity")
    async def inner(run_id: str, event_type: str, summary: str):
        if track is not None:
            track.append({"event_type": event_type, "summary": summary})
        return {"event_id": str(uuid.uuid4())}

    return inner


def _mock_tests():
    from temporalio import activity

    @activity.defn(name="run_tests_activity")
    async def fn(run_id: str):
        return {"passed": True, "output": "ok"}

    return fn


def _mock_execute_loop():
    from temporalio import activity

    @activity.defn(name="execute_agent_loop_activity")
    async def inner(
        run_id: str,
        repo_id: str,
        org_id: str,
        plan_payload: dict,
        triggered_by_user_id: str | None = None,
        completed_steps: int = 0,
        *args,
        **kwargs,
    ):
        return {"steps": completed_steps + 1, "summary": "did the thing"}

    return inner


def _mock_provision():
    from temporalio import activity

    @activity.defn(name="provision_sandbox_activity")
    async def inner(run_id: str, repo_id: str, user_id: str | None):
        return {"sandbox_id": f"devorbyx-run-{run_id}", "provider": "docker"}

    return inner


def _mock_teardown():
    from temporalio import activity

    @activity.defn(name="teardown_sandbox_activity")
    async def inner(run_id: str):
        return {"torn_down": True, "sandbox_id": f"devorbyx-run-{run_id}"}

    return inner


def _mock_collect_diff():
    from temporalio import activity

    @activity.defn(name="collect_sandbox_diff_activity")
    async def inner(run_id: str):
        return {"has_diff": True, "changed_files": [], "shortstat": ""}

    return inner


def _mock_persist_gb():
    from temporalio import activity

    @activity.defn(name="persist_gate_b_rejection_activity")
    async def inner(run_id: str, violations: list):
        return {"persisted": True, "violations": len(violations)}

    return inner


def _mock_rollback():
    from temporalio import activity

    @activity.defn(name="rogue_agent_rollback_activity")
    async def inner(run_id: str, org_id: str):
        return {"rolled_back": True, "torn_down": True, "run_id": run_id}

    return inner


def _mock_regen():
    from temporalio import activity

    @activity.defn(name="regenerate_work_plan_activity")
    async def fn(*args, **kwargs):
        return {
            "run_id": RUN_ID,
            "plan": _camel_payload(),
            "model_name": "test-model",
            "plan_edit_history": [],
        }

    return fn


def _ghost_worker_activities(created: list, updated: list):
    """Full activity set for the Ghost Issue run, to the terminal completed state."""
    create_act, update_act = _ghost_comment_activities(created, updated)
    return [
        _mock_update(),
        _mock_generate(),
        _mock_gate_inputs(),
        _mock_persist_rejection(),
        _mock_notify(),
        _mock_recipients(),
        _mock_record_event(),
        _mock_provision(),
        _mock_execute_loop(),
        _mock_teardown(),
        _mock_collect_diff(),
        _mock_persist_gb(),
        _mock_rollback(),
        _mock_tests(),
        _mock_regen(),
        create_act,
        update_act,
    ]


@pytest.mark.asyncio
async def test_workflow_ghost_issue_completes_despite_update_404():
    """Ghost Issue Test: create comment succeeds, then update comments 404.

    The workflow must swallow the 404 (issue deleted mid-run), keep the
    sticky comment id, and reach the completed terminal state — never fail.
    """
    created_bodies: list[str] = []
    updated_bodies: list[str] = []

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-run-tq-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RunWorkflow],
            activities=_ghost_worker_activities(created_bodies, updated_bodies),
        ):
            handle = await start_run_workflow(
                env.client,
                run_id=RUN_ID,
                repo_id=REPO_ID,
                org_id=ORG_ID,
                title="Fix login bug",
                body="500 on empty email",
                issue_id=ISSUE_ID,
                triggered_by_user_id=None,
                task_queue=task_queue,
            )
            await handle.signal("approve", "user-owner")
            result = await handle.result()

    assert result["status"] == "approved"
    # The sticky comment was created once at run start...
    assert len(created_bodies) == 1
    assert "🤖" in created_bodies[0]
    # ...and every subsequent state transition attempted a PATCH (all 404s
    # from the ghost issue) without ever failing the workflow.
    assert len(updated_bodies) >= 2
    assert any("⏸️" in b for b in updated_bodies)  # awaiting_approval
    assert any("✅" in b for b in updated_bodies)  # completed
