"""Tests for SecretScanWorkflow, its activities, and worker registration (Task 130)."""

import uuid
from typing import Any

import pytest
from temporalio import activity
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from app.security.secret_scanner import SecretType, scan_diff
from app.workers.ingestion_worker import (
    ALL_INGESTION_ACTIVITIES,
    ALL_INGESTION_WORKFLOWS,
)
from app.workflows.secret_scanning_workflow import (
    SecretScanWorkflow,
    SecretScanWorkflowInput,
)

pytestmark = pytest.mark.usefixtures("internal_service_credential")

AWS_KEY_DIFF = (
    "diff --git a/src/config.py b/src/config.py\n"
    "+++ b/src/config.py\n"
    "@@ -1,1 +1,2 @@\n"
    "+aws_access_key_id = 'AKIAIOSFODNN7EXAMPLE'\n"
)


def test_worker_registers_secret_scan():
    assert SecretScanWorkflow in ALL_INGESTION_WORKFLOWS
    from app.activities.secret_scan import (
        dispatch_secret_alert_activity,
        fetch_commit_diff_activity,
        persist_leaked_secrets_activity,
        scan_diff_activity,
    )

    for act in (
        fetch_commit_diff_activity,
        scan_diff_activity,
        persist_leaked_secrets_activity,
        dispatch_secret_alert_activity,
    ):
        assert act in ALL_INGESTION_ACTIVITIES


@pytest.mark.asyncio
async def test_scan_diff_activity_runs_deterministic_scanner():
    """The scan activity surfaces the standard AWS example key via regex."""
    from app.activities.secret_scan import scan_diff_activity

    result = await scan_diff_activity(AWS_KEY_DIFF)
    assert result == [
        {
            "file_path": "src/config.py",
            "line_number": 1,
            "secret_type": str(SecretType.AWS_ACCESS_KEY),
            "hint": "AKIA...MPLE",
        }
    ]


@pytest.mark.asyncio
async def test_secret_scan_workflow_alerts_on_findings():
    """Full pipeline: fetch diff → scan → persist → in-app alert → webhook dispatch."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    commit_sha = "abc123def456"

    persisted: list[dict[str, Any]] = []
    notifications: list[dict[str, Any]] = []
    webhook_events: list[dict[str, Any]] = []

    @activity.defn(name="fetch_commit_diff_activity")
    async def mock_fetch_commit_diff(
        repo_full_name: str,
        sha: str,
        installation_id: int | None = None,
    ) -> dict[str, Any]:
        return {"diff": AWS_KEY_DIFF, "skipped": False}

    @activity.defn(name="scan_diff_activity")
    async def mock_scan_diff(diff_text: str) -> list[dict[str, Any]]:
        return [
            {
                "file_path": "src/config.py",
                "line_number": 1,
                "secret_type": str(SecretType.AWS_ACCESS_KEY),
                "hint": "AKIA...MPLE",
            }
        ]

    @activity.defn(name="persist_leaked_secrets_activity")
    async def mock_persist(payload: dict[str, Any]) -> dict[str, Any]:
        persisted.append(payload)
        return {"inserted": len(payload["findings"]), "scanned": len(payload["findings"])}

    @activity.defn(name="send_in_app_notification_activity")
    async def mock_notify(payload: dict[str, Any]) -> dict[str, Any]:
        notifications.append(payload)
        return {"status": "sent", "user_id": str(uuid.uuid4())}

    @activity.defn(name="dispatch_secret_alert_activity")
    async def mock_dispatch_webhook(payload: dict[str, Any]) -> dict[str, Any]:
        webhook_events.append(payload)
        return {"matched": 1, "delivered": 1}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-secret-tq-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[SecretScanWorkflow],
            activities=[
                mock_fetch_commit_diff,
                mock_scan_diff,
                mock_persist,
                mock_notify,
                mock_dispatch_webhook,
            ],
        ):
            handle = await env.client.start_workflow(
                SecretScanWorkflow.run,
                SecretScanWorkflowInput(
                    repo_id=repo_id,
                    org_id=org_id,
                    repo_full_name="devorbyx/sample",
                    commit_sha=commit_sha,
                ),
                id=f"secret-scan-{repo_id}-{commit_sha}",
                task_queue=task_queue,
            )
            result = await handle.result()

    assert result["status"] == "alerted"
    assert result["findings"] == 1
    assert persisted[0]["org_id"] == org_id
    assert persisted[0]["commit_sha"] == commit_sha
    assert notifications[0]["type"] == "error"
    assert webhook_events[0]["commit_sha"] == commit_sha


@pytest.mark.asyncio
async def test_secret_scan_workflow_clean_commit_short_circuits():
    """No findings → no persistence and no alerts."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())

    calls: list[str] = []

    @activity.defn(name="fetch_commit_diff_activity")
    async def mock_fetch_commit_diff(
        repo_full_name: str,
        sha: str,
        installation_id: int | None = None,
    ) -> dict[str, Any]:
        return {
            "diff": (
                "diff --git a/readme.md b/readme.md\n"
                "+++ b/readme.md\n"
                "@@ -1,1 +1,2 @@\n"
                "+just documentation text here\n"
            ),
            "skipped": False,
        }

    @activity.defn(name="scan_diff_activity")
    async def mock_scan_diff(diff_text: str) -> list[dict[str, Any]]:
        return scan_diff(diff_text)

    @activity.defn(name="persist_leaked_secrets_activity")
    async def mock_persist(payload: dict[str, Any]) -> dict[str, Any]:
        calls.append("persisted")
        return {"inserted": 0, "scanned": 0}

    @activity.defn(name="send_in_app_notification_activity")
    async def mock_notify(payload: dict[str, Any]) -> dict[str, Any]:
        calls.append("notified")
        return {"status": "sent", "user_id": str(uuid.uuid4())}

    @activity.defn(name="dispatch_secret_alert_activity")
    async def mock_dispatch_webhook(payload: dict[str, Any]) -> dict[str, Any]:
        calls.append("webhook")
        return {"matched": 0, "delivered": 0}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-secret-clean-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[SecretScanWorkflow],
            activities=[
                mock_fetch_commit_diff,
                mock_scan_diff,
                mock_persist,
                mock_notify,
                mock_dispatch_webhook,
            ],
        ):
            handle = await env.client.start_workflow(
                SecretScanWorkflow.run,
                SecretScanWorkflowInput(
                    repo_id=repo_id,
                    org_id=org_id,
                    repo_full_name="devorbyx/sample",
                    commit_sha="deadbeef1234",
                ),
                id=f"secret-scan-clean-{repo_id}",
                task_queue=task_queue,
            )
            result = await handle.result()

    assert result == {"status": "clean", "findings": 0}
    assert calls == []


@pytest.mark.asyncio
async def test_secret_scan_workflow_skips_oversized_diffs():
    """Governance cap: oversized diffs are skipped before scanning."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())

    @activity.defn(name="fetch_commit_diff_activity")
    async def mock_fetch_commit_diff(
        repo_full_name: str,
        sha: str,
        installation_id: int | None = None,
    ) -> dict[str, Any]:
        return {"diff": "", "skipped": True}

    @activity.defn(name="scan_diff_activity")
    async def mock_scan_diff(diff_text: str) -> list[dict[str, Any]]:
        raise AssertionError("scanner must not run on skipped diffs")

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-secret-skip-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[SecretScanWorkflow],
            activities=[mock_fetch_commit_diff, mock_scan_diff],
        ):
            handle = await env.client.start_workflow(
                SecretScanWorkflow.run,
                SecretScanWorkflowInput(
                    repo_id=repo_id,
                    org_id=org_id,
                    repo_full_name="devorbyx/sample",
                    commit_sha="feedface9999",
                ),
                id=f"secret-scan-skip-{repo_id}",
                task_queue=task_queue,
            )
            result = await handle.result()

    assert result == {"status": "skipped", "findings": 0}
