"""Tests for DocsRefreshWorkflow, its activities, and worker registration (Task 190)."""

import uuid
from typing import Any

import pytest
from temporalio import activity
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from app.activities.docs_refresh import (
    extract_api_signals,
    select_docs_target,
    synthesize_docs_patch_activity,
)
from app.workers.ingestion_worker import (
    ALL_INGESTION_ACTIVITIES,
    ALL_INGESTION_WORKFLOWS,
)
from app.workflows.docs_refresh_workflow import (
    DocsRefreshWorkflow,
    DocsRefreshWorkflowInput,
)

VERSION_BUMP_DIFF = (
    "diff --git a/package.json b/package.json\n"
    "--- a/package.json\n"
    "+++ b/package.json\n"
    "@@ -1,3 +1,3 @@\n"
    '-  "version": "1.0.0"\n'
    '+  "version": "1.0.1"\n'
)

API_DIFF = (
    "diff --git a/src/api/users.py b/src/api/users.py\n"
    "--- a/src/api/users.py\n"
    "+++ b/src/api/users.py\n"
    "@@ -1,2 +1,5 @@\n"
    " existing = True\n"
    "+async def get_user_profile(user_id: str):\n"
    "+    return {}\n"
)


def test_worker_registers_docs_refresh():
    assert DocsRefreshWorkflow in ALL_INGESTION_WORKFLOWS
    from app.activities.docs_refresh import (
        commit_docs_patch_activity,
        create_docs_pr_activity,
        synthesize_docs_patch_activity,
    )

    for act in (
        synthesize_docs_patch_activity,
        commit_docs_patch_activity,
        create_docs_pr_activity,
    ):
        assert act in ALL_INGESTION_ACTIVITIES


def test_select_docs_target_prefers_changed_docs_file():
    assert select_docs_target(["src/x.py", "docs/guide.md"]) == "docs/guide.md"
    assert select_docs_target(["src/x.py"]) == "README.md"


def test_extract_api_signals_finds_new_function():
    assert extract_api_signals(API_DIFF) == ["async def get_user_profile(user_id: str):"]
    assert extract_api_signals(VERSION_BUMP_DIFF) == []


@pytest.mark.asyncio
async def test_synthesize_no_drift_without_api_signals():
    """Version-bump diffs exit no_drift before any network or LLM call."""
    result = await synthesize_docs_patch_activity(
        {
            "repo_full_name": "devorbyx/sample",
            "commit_sha": "abc123def456",
            "branch": "main",
            "installation_id": None,
            "org_id": str(uuid.uuid4()),
            "diff": VERSION_BUMP_DIFF,
            "affected_files": ["package.json"],
        }
    )
    assert result["status"] == "no_drift"


@pytest.mark.asyncio
async def test_docs_refresh_workflow_no_drift_creates_no_pr():
    """No-drift synthesis short-circuits: no commit, no PR."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())

    @activity.defn(name="fetch_commit_diff_activity")
    async def mock_fetch_commit_diff(
        repo_full_name: str,
        sha: str,
        installation_id: int | None = None,
    ) -> dict[str, Any]:
        return {"diff": VERSION_BUMP_DIFF, "skipped": False}

    @activity.defn(name="synthesize_docs_patch_activity")
    async def mock_synthesize(payload: dict[str, Any]) -> dict[str, Any]:
        return {"status": "no_drift", "reason": "no API-surface signals in diff"}

    @activity.defn(name="commit_docs_patch_activity")
    async def mock_commit(payload: dict[str, Any]) -> dict[str, Any]:
        raise AssertionError("commit must not run on no-drift")

    @activity.defn(name="create_docs_pr_activity")
    async def mock_create_pr(payload: dict[str, Any]) -> dict[str, Any]:
        raise AssertionError("PR creation must not run on no-drift")

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-docs-nodrift-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[DocsRefreshWorkflow],
            activities=[mock_fetch_commit_diff, mock_synthesize, mock_commit, mock_create_pr],
        ):
            handle = await env.client.start_workflow(
                DocsRefreshWorkflow.run,
                DocsRefreshWorkflowInput(
                    repo_id=repo_id,
                    org_id=org_id,
                    repo_full_name="devorbyx/sample",
                    commit_sha="abc123def456",
                ),
                id=f"docs-refresh-nodrift-{repo_id}",
                task_queue=task_queue,
            )
            result = await handle.result()

    assert result["status"] == "no_drift"


@pytest.mark.asyncio
async def test_docs_refresh_workflow_opens_pr_on_drift():
    """Full pipeline: fetch diff → synthesize → commit docs branch → open PR."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    commit_sha = "abc123def456"

    seen: dict[str, Any] = {}

    @activity.defn(name="fetch_commit_diff_activity")
    async def mock_fetch_commit_diff(
        repo_full_name: str,
        sha: str,
        installation_id: int | None = None,
    ) -> dict[str, Any]:
        return {"diff": API_DIFF, "skipped": False}

    @activity.defn(name="synthesize_docs_patch_activity")
    async def mock_synthesize(payload: dict[str, Any]) -> dict[str, Any]:
        seen["synthesize"] = payload
        return {
            "status": "patch_ready",
            "target_file": "README.md",
            "target_sha": "blobsha",
            "updated_content": "# Sample\n\n## get_user_profile\n",
            "summary": "Documented get_user_profile endpoint",
        }

    @activity.defn(name="commit_docs_patch_activity")
    async def mock_commit(payload: dict[str, Any]) -> dict[str, Any]:
        seen["commit"] = payload
        return {"docs_branch": "devorbit/docs-abc123de", "commit_sha": "newsha"}

    @activity.defn(name="create_docs_pr_activity")
    async def mock_create_pr(payload: dict[str, Any]) -> dict[str, Any]:
        seen["pr"] = payload
        return {"pr_url": "https://github.com/devorbyx/sample/pull/7", "pr_number": 7}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-docs-pr-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[DocsRefreshWorkflow],
            activities=[mock_fetch_commit_diff, mock_synthesize, mock_commit, mock_create_pr],
        ):
            handle = await env.client.start_workflow(
                DocsRefreshWorkflow.run,
                DocsRefreshWorkflowInput(
                    repo_id=repo_id,
                    org_id=org_id,
                    repo_full_name="devorbyx/sample",
                    commit_sha=commit_sha,
                ),
                id=f"docs-refresh-pr-{repo_id}",
                task_queue=task_queue,
            )
            result = await handle.result()

    assert result["status"] == "pr_created"
    assert result["pr_number"] == 7
    assert result["target_file"] == "README.md"
    assert result["docs_branch"] == "devorbit/docs-abc123de"
    # Commit lands on a docs branch off main — never the base branch itself.
    assert seen["commit"]["base_branch"] == "main"
    assert seen["commit"]["target_file"] == "README.md"
    assert seen["pr"]["docs_branch"].startswith("devorbit/docs-")
    assert seen["pr"]["base_branch"] == "main"
    assert seen["synthesize"]["commit_sha"] == commit_sha
