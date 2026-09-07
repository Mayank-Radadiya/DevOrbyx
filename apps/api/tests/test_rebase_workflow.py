"""Tests for RebaseWorkflow, update_branch_activity, and worker registration (Task 183)."""

import uuid
from typing import Any
from unittest.mock import AsyncMock, patch

import pytest
from temporalio import activity
from temporalio.exceptions import ApplicationError
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from app.activities.rebase import update_branch_activity
from app.workers.ingestion_worker import (
    ALL_INGESTION_ACTIVITIES,
    ALL_INGESTION_WORKFLOWS,
)
from app.workflows.rebase_workflow import RebaseWorkflow, RebaseWorkflowInput


class FakeResponse:
    def __init__(self, status_code=200, payload=None, text=""):
        self.status_code = status_code
        self._payload = payload if payload is not None else {}
        self.text = text or str(self._payload)

    def json(self):
        return self._payload


class FakeHttpClient:
    """Records every HTTP call; routes to canned responses by (method, url fragment)."""

    def __init__(self, routes):
        self.routes = routes  # list of (method, url_fragment, FakeResponse)
        self.recorded = []  # list of (method, url, json_body)

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    def _lookup(self, method, url):
        for m, fragment, response in self.routes:
            if m == method and fragment in url:
                return response
        raise AssertionError(f"No canned route for {method} {url}")

    async def get(self, url, headers=None, params=None):
        self.recorded.append(("GET", url, params))
        return self._lookup("GET", url)

    async def put(self, url, headers=None, json=None):
        self.recorded.append(("PUT", url, json))
        return self._lookup("PUT", url)


def _client_cls(fake):
    return lambda *args, **kwargs: fake


def _open_pr(head_ref="devorbyx/fix-a", head_sha="headsha123"):
    return {
        "number": 11,
        "state": "open",
        "merged": False,
        "head": {"ref": head_ref, "sha": head_sha},
    }


def _payload(**overrides):
    base: dict[str, Any] = {
        "repo_full_name": "acme/widgets",
        "branch_name": "devorbyx/fix-a",
        "pr_number": 11,
        "installation_id": 42,
    }
    base.update(overrides)
    return base


async def _run_activity(payload, fake):
    with (
        patch(
            "app.activities.rebase.get_installation_access_token",
            new=AsyncMock(return_value="tok"),
        ),
        patch("app.activities.rebase.httpx.AsyncClient", _client_cls(fake)),
    ):
        return await update_branch_activity(payload)


def test_worker_registers_rebase():
    assert RebaseWorkflow in ALL_INGESTION_WORKFLOWS
    assert update_branch_activity in ALL_INGESTION_ACTIVITIES


@pytest.mark.asyncio
async def test_update_branch_success_merges_base():
    fake = FakeHttpClient(
        [
            ("GET", "/repos/acme/widgets/pulls/11", FakeResponse(200, _open_pr())),
            ("PUT", "/pulls/11/update-branch", FakeResponse(202, {"message": "Updating..."})),
        ]
    )
    res = await _run_activity(_payload(), fake)

    assert res["status"] == "updated"
    assert res["pr_number"] == 11
    put_call = [c for c in fake.recorded if c[0] == "PUT"][0]
    assert put_call[2] == {"expected_head_sha": "headsha123"}


@pytest.mark.asyncio
async def test_update_branch_conflict_is_graceful_noop():
    """422 from update-branch (merge conflict) must not raise — Task 184 owns handoff."""
    fake = FakeHttpClient(
        [
            ("GET", "/repos/acme/widgets/pulls/11", FakeResponse(200, _open_pr())),
            ("PUT", "/pulls/11/update-branch", FakeResponse(422, {}, text="Merge conflict")),
        ]
    )
    res = await _run_activity(_payload(), fake)

    assert res["status"] == "conflict"
    assert res["pr_number"] == 11


@pytest.mark.asyncio
async def test_update_branch_skips_closed_pr():
    fake = FakeHttpClient(
        [
            (
                "GET",
                "/repos/acme/widgets/pulls/11",
                FakeResponse(200, {**_open_pr(), "state": "closed"}),
            ),
        ]
    )
    res = await _run_activity(_payload(), fake)

    assert res == {"status": "skipped", "reason": "PR not open"}
    assert [c for c in fake.recorded if c[0] == "PUT"] == []


@pytest.mark.asyncio
async def test_update_branch_skips_moved_head():
    """PR retargeted off the AI branch (human takeover) is never touched."""
    fake = FakeHttpClient(
        [
            ("GET", "/repos/acme/widgets/pulls/11", FakeResponse(200, _open_pr("main"))),
        ]
    )
    res = await _run_activity(_payload(), fake)

    assert res == {"status": "skipped", "reason": "PR head moved off AI branch"}
    assert [c for c in fake.recorded if c[0] == "PUT"] == []


@pytest.mark.asyncio
async def test_update_branch_skips_missing_pr():
    fake = FakeHttpClient(
        [("GET", "/repos/acme/widgets/pulls/11", FakeResponse(404, {}, text="Not Found"))]
    )
    res = await _run_activity(_payload(), fake)

    assert res == {"status": "skipped", "reason": "PR not found"}


@pytest.mark.asyncio
async def test_update_branch_skips_without_installation():
    with (
        patch(
            "app.activities.rebase.get_installation_access_token",
            new=AsyncMock(return_value=""),
        ),
    ):
        res = await update_branch_activity(_payload())

    assert res == {"status": "skipped", "reason": "no GitHub App installation"}


@pytest.mark.asyncio
async def test_update_branch_skips_invalid_input():
    res = await update_branch_activity({"repo_full_name": "", "branch_name": "", "pr_number": 0})
    assert res == {"status": "skipped", "reason": "missing repo, branch, or PR number"}


@pytest.mark.asyncio
async def test_update_branch_raises_on_server_error():
    fake = FakeHttpClient(
        [
            ("GET", "/repos/acme/widgets/pulls/11", FakeResponse(200, _open_pr())),
            ("PUT", "/pulls/11/update-branch", FakeResponse(500, {}, text="Server Error")),
        ]
    )
    with pytest.raises(ApplicationError, match="HTTP 500"):
        await _run_activity(_payload(), fake)


@pytest.mark.asyncio
async def test_rebase_workflow_returns_activity_result_with_run_id():
    run_id = str(uuid.uuid4())

    @activity.defn(name="update_branch_activity")
    async def mock_update_branch(payload: dict[str, Any]) -> dict[str, Any]:
        assert payload["pr_number"] == 11
        return {"status": "updated", "pr_number": 11, "branch_name": "devorbyx/fix-a"}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-rebase-tq-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RebaseWorkflow],
            activities=[mock_update_branch],
        ):
            handle = await env.client.start_workflow(
                RebaseWorkflow.run,
                RebaseWorkflowInput(
                    run_id=run_id,
                    repo_id=str(uuid.uuid4()),
                    org_id=str(uuid.uuid4()),
                    repo_full_name="acme/widgets",
                    branch_name="devorbyx/fix-a",
                    pr_number=11,
                    base_sha="deadbeef1234",
                    stagger_index=3,
                ),
                id=f"rebase-{run_id}-deadbeef1234",
                task_queue=task_queue,
            )
            result = await handle.result()

    assert result["status"] == "updated"
    assert result["run_id"] == run_id


@pytest.mark.asyncio
async def test_rebase_workflow_accepts_dict_input():
    run_id = str(uuid.uuid4())

    @activity.defn(name="update_branch_activity")
    async def mock_update_branch(payload: dict[str, Any]) -> dict[str, Any]:
        return {"status": "conflict", "pr_number": payload["pr_number"]}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-rebase-dict-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[RebaseWorkflow],
            activities=[mock_update_branch],
        ):
            handle = await env.client.start_workflow(
                RebaseWorkflow.run,
                {
                    "run_id": run_id,
                    "repo_id": str(uuid.uuid4()),
                    "org_id": str(uuid.uuid4()),
                    "repo_full_name": "acme/widgets",
                    "branch_name": "devorbyx/fix-a",
                    "pr_number": 11,
                    "base_sha": "deadbeef1234",
                },
                id=f"rebase-dict-{run_id}",
                task_queue=task_queue,
            )
            result = await handle.result()

    assert result == {"status": "conflict", "pr_number": 11, "run_id": run_id}
