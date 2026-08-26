"""Task 58 — project artifact chunk builder + GitHub feed fetcher tests."""

from unittest.mock import AsyncMock, MagicMock

import httpx
import pytest

from app.ingestion.project_artifacts import (
    build_artifact_chunks,
    fetch_repo_commits,
    fetch_repo_issues,
    fetch_repo_pulls,
)


def test_build_artifact_chunks_maps_all_three_types():
    issues = [{"number": 1, "state": "open", "title": "Bug", "body": "crash"}]
    pulls = [{"number": 2, "state": "merged", "title": "Fix", "body": "patch"}]
    commits = [{"sha": "abc1234def5678", "commit": {"message": "Add feature"}}]

    chunks = build_artifact_chunks(issues, pulls, commits)

    assert {c["chunk_type"] for c in chunks} == {"issue", "pr", "commit"}
    assert all(c["file_path"] is None for c in chunks)


def test_issue_chunks_carry_number_and_body():
    issues = [
        {"number": 42, "state": "closed", "title": "Login broken", "body": "Steps to reproduce"}
    ]
    chunks = build_artifact_chunks(issues, [], [])

    assert len(chunks) == 1
    assert chunks[0]["chunk_type"] == "issue"
    assert chunks[0]["entity_name"] == "#42"
    assert "Issue #42 [closed]: Login broken" in chunks[0]["chunk_text"]
    assert "Steps to reproduce" in chunks[0]["chunk_text"]


def test_pr_chunks_carry_number_and_state():
    pulls = [{"number": 7, "state": "open", "title": "Add retry", "body": "With backoff"}]
    chunks = build_artifact_chunks([], pulls, [])

    assert len(chunks) == 1
    assert chunks[0]["chunk_type"] == "pr"
    assert chunks[0]["entity_name"] == "#7"
    assert chunks[0]["chunk_text"].startswith("Pull Request #7 [open]: Add retry")


def test_commit_chunks_use_short_sha_entity():
    commits = [{"sha": "a1b2c3d4e5f6789012345", "commit": {"message": "Refactor auth"}}]
    chunks = build_artifact_chunks([], [], commits)

    assert chunks[0]["chunk_type"] == "commit"
    assert chunks[0]["entity_name"] == "a1b2c3d"
    assert chunks[0]["chunk_text"] == "Commit a1b2c3d: Refactor auth"


def test_empty_inputs_yield_no_chunks():
    assert build_artifact_chunks([], [], []) == []


def test_null_bodies_still_produce_nonempty_text():
    issues = [{"number": 3, "state": "open", "title": "Title only", "body": None}]
    commits = [{"sha": "abc1234ffff", "commit": {"message": ""}}]

    chunks = build_artifact_chunks(issues, [], commits)

    # Null-body issue still yields its title line...
    issue_chunk = next(c for c in chunks if c["chunk_type"] == "issue")
    assert issue_chunk["chunk_text"].strip()
    # ...but an empty commit message is not worth embedding
    assert all(c["chunk_type"] != "commit" for c in chunks)


def test_per_type_cap_enforced():
    issues = [{"number": n, "state": "open", "title": f"I{n}", "body": None} for n in range(50)]
    chunks = build_artifact_chunks(issues, [], [], max_per_type=10)
    assert len(chunks) == 10


def test_pr_items_inside_issues_payload_are_not_double_counted():
    """The /issues endpoint also returns PRs; those must not duplicate pr chunks."""
    issues = [
        {"number": 9, "state": "open", "title": "Real issue", "body": None},
        {
            "number": 8,
            "state": "open",
            "title": "Actually a PR",
            "body": None,
            "pull_request": {"url": "https://api.github.com/repos/o/r/pulls/8"},
        },
    ]
    pulls = [{"number": 8, "state": "open", "title": "Actually a PR", "body": None}]

    chunks = build_artifact_chunks(issues, pulls, [])

    issue_chunks = [c for c in chunks if c["chunk_type"] == "issue"]
    pr_chunks = [c for c in chunks if c["chunk_type"] == "pr"]
    assert len(issue_chunks) == 1
    assert len(pr_chunks) == 1


def _client_raising() -> MagicMock:
    req = MagicMock()
    resp = MagicMock()
    resp.status_code = 404
    client = MagicMock()
    client.get = AsyncMock(
        side_effect=httpx.HTTPStatusError("Not Found", request=req, response=resp)
    )
    return client


@pytest.mark.asyncio
async def test_fetch_repo_commits_handles_http_error():
    with pytest.raises(httpx.HTTPStatusError):
        await fetch_repo_commits(_client_raising(), "org/repo", token="")


@pytest.mark.asyncio
async def test_fetch_repo_issues_and_pulls_paginate_once_for_empty_pages():
    client = MagicMock()
    empty_resp = MagicMock()
    empty_resp.raise_for_status = lambda: None
    empty_resp.json = lambda: []
    client.get = AsyncMock(return_value=empty_resp)

    assert await fetch_repo_issues(client, "org/repo", token="t") == []
    assert await fetch_repo_pulls(client, "org/repo", token="t") == []
