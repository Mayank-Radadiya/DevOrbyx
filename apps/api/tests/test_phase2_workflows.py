"""Task 200: Phase 2 integration tests (Python slice).

System-level tests for the Temporal/DB seams behind the Phase 2
differentiators: auto-rebase happy path, CI-fix log extraction, and the
AI PR negotiation chain (fetch diff -> publish review commit).

Conventions follow apps/api/tests/test_rebase_workflow.py (FakeHttpClient,
WorkflowEnvironment.start_time_skipping) and test_ci_fix_activities.py
(patched get_db_pool / installation token / httpx.AsyncClient).

All GitHub API traffic goes through FakeAsyncClient — no live network.
DB is faked via AsyncMock pools except where noted. PR preview lifecycle
and public claim/sponsored-budget flows have no handlers yet and are
pinned as skipped contracts (see BLOCKER notes).
"""

import uuid
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from temporalio import activity
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from app.activities.github_activities import (
    extract_ci_failure_logs_activity,
    truncate_ci_logs,
)
from app.activities.pr_review import (
    fetch_pr_diff_activity,
    publish_pr_review_activity,
)
from app.activities.rebase import update_branch_activity
from app.workflows.rebase_workflow import RebaseWorkflow, RebaseWorkflowInput


class FakeResponse:
    def __init__(self, status_code=200, payload=None, text=""):
        self.status_code = status_code
        self._payload = payload if payload is not None else {}
        self.text = text or str(self._payload)

    def json(self):
        return self._payload


class FakeAsyncClient:
    """httpx.AsyncClient stand-in; routes canned responses by (method, url fragment)."""

    def __init__(self, routes, *args, **kwargs):
        self.routes = routes
        self.recorded: list[tuple[str, str, Any]] = []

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

    async def post(self, url, headers=None, json=None):
        self.recorded.append(("POST", url, json))
        return self._lookup("POST", url)

    async def put(self, url, headers=None, json=None):
        self.recorded.append(("PUT", url, json))
        return self._lookup("PUT", url)


def make_pool(fetchrow_value=None):
    conn = AsyncMock()
    conn.fetchrow.return_value = fetchrow_value
    conn.execute.return_value = "INSERT 0 1"
    ctx = AsyncMock()
    ctx.__aenter__.return_value = conn
    ctx.__aexit__.return_value = False
    pool = MagicMock()
    pool.acquire.return_value = ctx
    return pool, conn


def generate_10k_line_log() -> str:
    lines = [f"[BUILD] Line {i}: Compiling module_{i}..." for i in range(1, 7501)]
    lines += [
        "=== RUN   TestAuthMiddleware",
        "    auth_test.go:128: Error: Test failed: Expected status 200 but received 500",
        "    Traceback (most recent call last):",
        "      at VerifyToken (token.go:45)",
        "--- FAIL: TestAuthMiddleware (0.42s)",
        "fatal: database connection timeout during test",
        "FAIL",
    ]
    lines += [f"[CLEANUP] Line {i}: Removing temp file..." for i in range(1, 2492)]
    lines += ["FAILED: 1 failed, 41 passed", "exit status 1"]
    return "\n".join(lines)


OPEN_PR = {
    "number": 11,
    "state": "open",
    "merged": False,
    "head": {"ref": "devorbyx/fix-a", "sha": "headsha111"},
}


def ci_pool():
    return make_pool({"full_name": "acme/demo", "github_installation_id": 12345})


@pytest.mark.asyncio
async def test_ci_extract_workflow_run_logs_end_to_end():
    """Mock workflow_run.completed failure -> jobs listed -> error logs extracted+truncated."""
    raw_log = generate_10k_line_log()
    assert len(raw_log.splitlines()) == 10000
    pool, _ = ci_pool()
    client = FakeAsyncClient(
        [
            (
                "GET",
                "/actions/runs/987654321/jobs",
                FakeResponse(
                    200,
                    {
                        "jobs": [
                            {"id": 555, "name": "build-and-test", "conclusion": "failure"},
                            {"id": 556, "name": "lint", "conclusion": "success"},
                        ]
                    },
                ),
            ),
            ("GET", "/actions/jobs/555/logs", FakeResponse(200, {}, text=raw_log)),
        ]
    )
    with (
        patch("app.activities.github_activities.get_db_pool", return_value=pool),
        patch(
            "app.activities.github_activities.get_installation_access_token",
            AsyncMock(return_value="tok"),
        ),
        patch("httpx.AsyncClient", return_value=client),
    ):
        result = await extract_ci_failure_logs_activity(
            str(uuid.uuid4()), "workflow_run:987654321", None
        )

    assert result["success"] is True
    assert result["job_name"] == "build-and-test"
    assert result["original_lines"] == 10000
    assert result["truncated_lines"] <= 505
    assert "Error: Test failed" in result["logs"]
    assert "Traceback (most recent call last):" in result["logs"]
    assert "exit status 1" in result["logs"]
    # Failing job's logs endpoint was hit, not the green job's.
    assert any(m == "GET" and "/actions/jobs/555/logs" in u for m, u, _ in client.recorded)
    assert not any("/actions/jobs/556/logs" in u for _, u, _ in client.recorded)


@pytest.mark.asyncio
async def test_ci_extract_expired_logs_fails_gracefully():
    """410 from GitHub -> structured failure, no exception (expired-log edge)."""
    pool, _ = ci_pool()
    client = FakeAsyncClient([("GET", "/actions/runs/1/jobs", FakeResponse(410, {}, text="Gone"))])
    with (
        patch("app.activities.github_activities.get_db_pool", return_value=pool),
        patch(
            "app.activities.github_activities.get_installation_access_token",
            AsyncMock(return_value="tok"),
        ),
        patch("httpx.AsyncClient", return_value=client),
    ):
        result = await extract_ci_failure_logs_activity(
            str(uuid.uuid4()), "workflow_run:1", "https://logs"
        )

    assert result["success"] is False
    assert result["status"] == 410


@pytest.mark.asyncio
async def test_truncate_ci_logs_preserves_error_boundaries():
    truncated = truncate_ci_logs(generate_10k_line_log(), max_lines=500)
    assert len(truncated.splitlines()) <= 505
    assert "Traceback (most recent call last):" in truncated
    assert "omitted lines" in truncated


@pytest.mark.asyncio
async def test_rebase_activity_merges_base_on_movement():
    """Base moved -> update-branch API merges it into the agent branch (happy path)."""
    client = FakeAsyncClient(
        [
            ("GET", "/pulls/11", FakeResponse(200, OPEN_PR)),
            ("PUT", "/pulls/11/update-branch", FakeResponse(202, {"message": "Updating"})),
        ]
    )
    with (
        patch(
            "app.activities.rebase.get_installation_access_token",
            AsyncMock(return_value="tok"),
        ),
        patch("httpx.AsyncClient", return_value=client),
    ):
        result = await update_branch_activity(
            {
                "repo_full_name": "acme/demo",
                "branch_name": "devorbyx/fix-a",
                "pr_number": 11,
                "installation_id": 12345,
            }
        )

    assert result["status"] == "updated"
    assert result["pr_number"] == 11
    assert result["branch_name"] == "devorbyx/fix-a"
    puts = [r for r in client.recorded if r[0] == "PUT"]
    assert len(puts) == 1
    # expected_head_sha pins the merge to the verified head (race safety).
    assert puts[0][2] == {"expected_head_sha": "headsha111"}


@pytest.mark.asyncio
async def test_rebase_workflow_completes_and_echoes_run_id():
    """Temporal RebaseWorkflow (time-skipping) -> activity result + run identity."""
    run_id = str(uuid.uuid4())
    seen: dict[str, Any] = {}

    @activity.defn(name="update_branch_activity")
    async def mock_update_branch(payload: dict[str, Any]) -> dict[str, Any]:
        seen.update(payload)
        assert payload["repo_full_name"] == "acme/demo"
        assert payload["branch_name"] == "devorbyx/fix-a"
        assert payload["pr_number"] == 11
        return {"status": "updated", "pr_number": 11, "branch_name": payload["branch_name"]}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-phase2-rebase-{uuid.uuid4()}"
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
                    repo_full_name="acme/demo",
                    branch_name="devorbyx/fix-a",
                    pr_number=11,
                    base_sha="deadbeef1234",
                ),
                id=f"rebase-{run_id}-deadbeef1234",
                task_queue=task_queue,
            )
            result = await handle.result()

    assert result["status"] == "updated"
    assert result["run_id"] == run_id
    assert seen["branch_name"] == "devorbyx/fix-a"


@pytest.mark.asyncio
@pytest.mark.usefixtures("internal_service_credential")
async def test_negotiation_fetch_diff_then_publish_review() -> None:
    """PR review comment flow: fetch sanitized diff -> publish review commit via API."""
    diff_text = (
        "diff --git a/src/auth.ts b/src/auth.ts\n"
        "+export function verify(token: string) { return true; }\n"
    )
    fetch_client = FakeAsyncClient([("GET", "/pulls/42", FakeResponse(200, {}, text=diff_text))])
    publish_client = FakeAsyncClient(
        [("POST", "/api/internal/github/pulls/review", FakeResponse(200, {"ok": True}))]
    )
    pool, conn = make_pool({"full_name": "acme/demo", "github_installation_id": 12345})

    with (
        patch(
            "app.activities.pr_review.get_installation_access_token",
            AsyncMock(return_value="tok"),
        ),
        patch("httpx.AsyncClient", return_value=fetch_client),
    ):
        diff = await fetch_pr_diff_activity(
            str(uuid.uuid4()), "acme/demo", 42, installation_id=12345
        )
    assert diff["total_files"] >= 1

    with (
        patch("app.activities.pr_review.get_db_pool", return_value=pool),
        patch("httpx.AsyncClient", return_value=publish_client),
    ):
        published = await publish_pr_review_activity(
            str(uuid.uuid4()),
            str(uuid.uuid4()),
            42,
            "abc123def456",
            "acme/demo",
            "Looks good with one nit.",
            inline_comments=[],
            approval_status="COMMENT",
            installation_id=12345,
        )

    assert published["status"] == "published"
    assert published["pr_number"] == 42
    posts = [r for r in publish_client.recorded if r[0] == "POST"]
    assert len(posts) == 1
    sent = posts[0][2]
    assert sent["summary"] == "Looks good with one nit."
    assert sent["commit_sha"] == "abc123def456"
    # Verdict persisted idempotently (best-effort, must not block publish).
    assert conn.execute.await_count >= 1


@pytest.mark.asyncio
async def test_preview_provisioning_blocker():
    pytest.skip(
        "web-slice covered (apps/web preview-env.test.ts + phase2-apis.test.ts "
        "PR preview lifecycle); no Python handler by design — previews are Next.js"
    )


@pytest.mark.asyncio
async def test_preview_teardown_blocker():
    pytest.skip(
        "web-slice covered (apps/web preview-env.test.ts + phase2-apis.test.ts "
        "PR preview lifecycle); no Python handler by design — previews are Next.js"
    )


@pytest.mark.asyncio
async def test_public_claim_flow_blocker():
    pytest.skip(
        "web-slice covered (apps/web claim.test.ts + claim-route.test.ts + "
        "phase2-apis.test.ts public claim flow); no Python handler by design — "
        "claims are a Next.js route"
    )
