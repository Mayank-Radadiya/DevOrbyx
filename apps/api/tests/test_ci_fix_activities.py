"""Tests for Task 186 CI log extraction, truncation, and workflow integration."""

import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.activities.github_activities import (
    extract_ci_failure_logs_activity,
    truncate_ci_logs,
    update_ci_failure_status_activity,
)
from app.activities.run_planning import run_workflow_input_from_dict
from app.schemas.run import RunWorkflowInput


def generate_10k_line_log() -> str:
    lines = [f"[BUILD] Line {i}: Compiling module_{i}..." for i in range(1, 7501)]
    lines.append("=== RUN   TestDatabaseConnection")
    lines.append("    db_test.py:42: Error: failed to connect to postgres on localhost:5432")
    lines.append("    Traceback (most recent call last):")
    lines.append("      File 'db_test.py', line 45, in test_connect")
    lines.append("        raise ConnectionError('timeout')")
    lines.append("--- FAIL: TestDatabaseConnection (1.23s)")
    lines.append("fatal: fatal error in test suite")
    # 7500 build + 7 error + 2491 cleanup + 2 exit = 10,000 lines
    lines.extend([f"[CLEANUP] Line {i}: Removing temp file..." for i in range(1, 2492)])
    lines.append("FAILED: 1 failed, 41 passed")
    lines.append("exit status 1")
    return "\n".join(lines)


def test_truncate_ci_logs_under_limit():
    short_log = "line 1\nline 2\nError: test failed\nline 4"
    assert truncate_ci_logs(short_log, max_lines=500) == short_log


def test_truncate_ci_logs_10k_lines():
    huge_log = generate_10k_line_log()
    assert len(huge_log.splitlines()) == 10000

    truncated = truncate_ci_logs(huge_log, max_lines=500)
    lines = truncated.splitlines()

    assert len(lines) <= 505
    assert "Error: failed to connect to postgres" in truncated
    assert "Traceback (most recent call last):" in truncated
    assert "--- FAIL: TestDatabaseConnection" in truncated
    assert "FAILED: 1 failed, 41 passed" in truncated
    assert "exit status 1" in truncated
    assert "... [ DevOrbit: omitted lines" in truncated


def test_truncate_ci_logs_no_errors_fallback_tail():
    plain_log = "\n".join(f"Plain step {i}" for i in range(1, 2001))
    truncated = truncate_ci_logs(plain_log, max_lines=500)
    lines = truncated.splitlines()

    assert len(lines) <= 502
    assert "Plain step 2000" in truncated
    assert "showing last 500 lines" in truncated
    assert "Plain step 1\n" not in truncated


@pytest.mark.asyncio
async def test_extract_ci_failure_logs_workflow_run_404():
    mock_conn = AsyncMock()
    mock_conn.fetchrow.return_value = {
        "full_name": "acme/demo",
        "github_installation_id": 99999,
    }

    mock_pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__.return_value = mock_conn
    ctx.__aexit__.return_value = False
    mock_pool.acquire.return_value = ctx

    mock_res = MagicMock()
    mock_res.status_code = 404

    with (
        patch("app.activities.github_activities.get_db_pool", return_value=mock_pool),
        patch(
            "app.activities.github_activities.get_installation_access_token",
            return_value="tok_123",
        ),
        patch("httpx.AsyncClient.get", return_value=mock_res),
    ):
        result = await extract_ci_failure_logs_activity(
            repo_id=str(uuid.uuid4()),
            external_run_id="workflow_run:12345",
        )

        assert result["success"] is False
        assert result["status"] == 404
        assert "expired or are inaccessible" in result["error"]
        assert result["logs"] == ""


@pytest.mark.asyncio
async def test_extract_ci_failure_logs_workflow_run_success():
    mock_conn = AsyncMock()
    mock_conn.fetchrow.return_value = {
        "full_name": "acme/demo",
        "github_installation_id": 99999,
    }

    mock_pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__.return_value = mock_conn
    ctx.__aexit__.return_value = False
    mock_pool.acquire.return_value = ctx

    jobs_res = MagicMock()
    jobs_res.status_code = 200
    jobs_res.json.return_value = {
        "jobs": [
            {"id": 888, "name": "unit-tests", "conclusion": "failure"},
        ]
    }

    log_res = MagicMock()
    log_res.status_code = 200
    log_res.text = "Build started\nError: compilation failed\nBuild ended with error"

    async def mock_get(url, **kwargs):
        if "actions/jobs" in url:
            return log_res
        return jobs_res

    with (
        patch("app.activities.github_activities.get_db_pool", return_value=mock_pool),
        patch(
            "app.activities.github_activities.get_installation_access_token",
            return_value="tok_123",
        ),
        patch("httpx.AsyncClient.get", side_effect=mock_get),
    ):
        result = await extract_ci_failure_logs_activity(
            repo_id=str(uuid.uuid4()),
            external_run_id="workflow_run:12345",
        )

        assert result["success"] is True
        assert "Error: compilation failed" in result["logs"]
        assert result["job_name"] == "unit-tests"


@pytest.mark.asyncio
async def test_update_ci_failure_status_activity():
    mock_conn = AsyncMock()
    mock_pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__.return_value = mock_conn
    ctx.__aexit__.return_value = False
    mock_pool.acquire.return_value = ctx

    ci_id = str(uuid.uuid4())
    with patch("app.activities.github_activities.get_db_pool", return_value=mock_pool):
        result = await update_ci_failure_status_activity(ci_id, "resolved")
        assert result == {"ci_failure_id": ci_id, "status": "resolved"}
        mock_conn.execute.assert_called_once()


def test_run_workflow_input_synthetic():
    raw = {
        "runId": "r1",
        "repoId": "repo1",
        "orgId": "org1",
        "ciFailureId": "f1",
        "isSynthetic": True,
        "title": "Fix CI",
        "body": "CI logs",
    }
    obj = run_workflow_input_from_dict(raw)
    assert isinstance(obj, RunWorkflowInput)
    assert obj.ci_failure_id == "f1"
    assert obj.is_synthetic is True
    assert obj.title == "Fix CI"
