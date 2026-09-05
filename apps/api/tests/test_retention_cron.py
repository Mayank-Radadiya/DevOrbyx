"""Tests for DailyRetentionSweepWorkflow and automated retention cron (Task 148).

Covers:
1. SLA Violation Test: Inactive repo disconnected > 24 hours ago with remaining embeddings
   is detected, emits high-severity critical alert with specific IDs, and triggers purge
   remediation.
2. Freshly disconnected repo (< 24 hours) or active repo is NOT flagged as violation.
3. Leftover on-disk clone folder detection for disconnected repos.
4. Accounts/Orgs SLA violations: soft-deleted org (> 24h) with BYOK keys, runs, or embeddings.
5. Daily retention sweep cron schedule creation, idempotency, and update on worker restart.
6. Compatibility shims under /apps/workers/temporal/...
"""

import sys
import tempfile
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from temporalio import activity
from temporalio.client import (
    ScheduleAlreadyRunningError,
    ScheduleOverlapPolicy,
)
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from app.activities.audit_activities import (
    audit_orphaned_data_activity,
    emit_retention_alert_activity,
)
from app.workflows.retention_cron import (
    RETENTION_SWEEP_CRON,
    RETENTION_SWEEP_SCHEDULE_ID,
    DailyRetentionSweepWorkflow,
    ensure_daily_retention_sweep_schedule,
)


def _mock_pool(conn: MagicMock) -> MagicMock:
    """Pool mock whose acquire() yields `conn` via async context manager."""
    pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__.return_value = conn
    ctx.__aexit__.return_value = False
    pool.acquire.return_value = ctx
    return pool


# =============================================================================
# 1. Activity Unit Tests: audit_orphaned_data_activity
# =============================================================================


@pytest.mark.asyncio
async def test_audit_activity_detects_inactive_repo_with_embeddings_past_24h():
    """Identifies a repo marked inactive 25h ago that still has 5 rows in embeddings table."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    disconnected_at = datetime.now(UTC) - timedelta(hours=25)

    mock_conn = MagicMock()
    # 1. Fetch inactive repos
    # 2. Fetch embeddings count
    # 3. Fetch code_embeddings count
    # 4. Fetch missing repo embeddings
    # 5. Fetch byok orphans
    # 6. Fetch run orphans
    # 7. Fetch emb org orphans
    mock_conn.fetch = AsyncMock(
        side_effect=[
            # inactive repos
            [{"repo_id": repo_id, "org_id": org_id, "updated_at": disconnected_at}],
            [{"repo_id": repo_id, "cnt": 5}],  # embeddings
            [],  # code_embeddings
            [],  # missing repo embs
            [],  # byok orphans
            [],  # run orphans
            [],  # emb org orphans
        ]
    )
    pool = _mock_pool(mock_conn)

    with (
        patch("app.activities.audit_activities.get_db_pool", AsyncMock(return_value=pool)),
        patch("app.activities.audit_activities.activity.heartbeat"),
    ):
        result = await audit_orphaned_data_activity()

    assert result["status"] == "success"
    assert result["violations_found"] is True
    assert repo_id in result["orphaned_repo_ids"]
    assert len(result["orphaned_repos"]) == 1
    assert result["orphaned_repos"][0]["repo_id"] == repo_id
    assert result["orphaned_repos"][0]["embeddings_count"] == 5
    assert "5 embeddings row(s)" in result["orphaned_repos"][0]["reason"]


@pytest.mark.asyncio
async def test_audit_activity_detects_clone_folder_on_disk():
    """Identifies an inactive repo older than 24h with a leftover clone directory on disk."""
    repo_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    disconnected_at = datetime.now(UTC) - timedelta(hours=30)

    with tempfile.TemporaryDirectory() as tmp_base:
        base_path = Path(tmp_base).resolve()
        clone_folder = base_path / f"{repo_id}_shallow"
        clone_folder.mkdir(parents=True, exist_ok=True)
        (clone_folder / "README.md").write_text("code clone")

        mock_conn = MagicMock()
        mock_conn.fetch = AsyncMock(
            side_effect=[
                [{"repo_id": repo_id, "org_id": org_id, "updated_at": disconnected_at}],
                [],  # embeddings
                [],  # code_embeddings
                [],  # missing repo embs
                [],  # byok
                [],  # runs
                [],  # emb orgs
            ]
        )
        pool = _mock_pool(mock_conn)

        with (
            patch("app.activities.audit_activities.get_db_pool", AsyncMock(return_value=pool)),
            patch("app.activities.audit_activities.activity.heartbeat"),
        ):
            result = await audit_orphaned_data_activity({"base_dir": tmp_base, "cutoff_hours": 24})

        assert result["violations_found"] is True
        assert repo_id in result["orphaned_repo_ids"]
        assert len(result["orphaned_repos"][0]["disk_folders"]) == 1
        assert str(clone_folder) in result["orphaned_repos"][0]["disk_folders"]


@pytest.mark.asyncio
async def test_audit_activity_ignores_repos_within_sla_window():
    """Repos disconnected less than 24 hours ago are NOT flagged as violations."""
    mock_conn = MagicMock()
    # SQL query WHERE updated_at < $cutoff will return empty list for repos disconnected 2 hours ago
    mock_conn.fetch = AsyncMock(
        side_effect=[
            [],  # No inactive repos older than 24h
            [],  # missing repo embs
            [],  # byok
            [],  # runs
            [],  # emb orgs
        ]
    )
    pool = _mock_pool(mock_conn)

    with (
        patch("app.activities.audit_activities.get_db_pool", AsyncMock(return_value=pool)),
        patch("app.activities.audit_activities.activity.heartbeat"),
    ):
        result = await audit_orphaned_data_activity({"cutoff_hours": 24})

    assert result["status"] == "success"
    assert result["violations_found"] is False
    assert result["orphaned_repo_ids"] == []
    assert result["orphaned_org_ids"] == []


@pytest.mark.asyncio
async def test_audit_activity_detects_soft_deleted_org_violations():
    """Identifies soft-deleted orgs older than 24h that still have BYOK keys or runs."""
    org_id = str(uuid.uuid4())

    mock_conn = MagicMock()
    mock_conn.fetch = AsyncMock(
        side_effect=[
            [],  # inactive repos
            [],  # missing repo embs
            [{"org_id": org_id, "cnt": 2}],  # byok orphans
            [{"org_id": org_id, "cnt": 4}],  # run orphans
            [],  # emb org orphans
        ]
    )
    pool = _mock_pool(mock_conn)

    with (
        patch("app.activities.audit_activities.get_db_pool", AsyncMock(return_value=pool)),
        patch("app.activities.audit_activities.activity.heartbeat"),
    ):
        result = await audit_orphaned_data_activity()

    assert result["violations_found"] is True
    assert org_id in result["orphaned_org_ids"]
    assert len(result["orphaned_orgs"]) == 1
    assert result["orphaned_orgs"][0]["org_id"] == org_id
    assert result["orphaned_orgs"][0]["byok_keys_count"] == 2
    assert result["orphaned_orgs"][0]["runs_count"] == 4


@pytest.mark.asyncio
async def test_emit_retention_alert_activity_logs_and_returns_critical():
    """Verifies critical alert payload contains specific un-purged IDs."""
    repo_ids = [str(uuid.uuid4()), str(uuid.uuid4())]
    org_ids = [str(uuid.uuid4())]

    with patch("app.activities.audit_activities.logger.critical") as mock_critical:
        res = await emit_retention_alert_activity(
            {
                "orphaned_repo_ids": repo_ids,
                "orphaned_org_ids": org_ids,
                "details": {"test": True},
            }
        )

    assert res["status"] == "alert_emitted"
    assert res["severity"] == "critical"
    assert res["orphaned_repo_ids"] == repo_ids
    assert res["orphaned_org_ids"] == org_ids
    mock_critical.assert_called_once()
    logged_msg = mock_critical.call_args[0][0]
    for r in repo_ids:
        assert r in logged_msg
    for o in org_ids:
        assert o in logged_msg


# =============================================================================
# 2. End-to-End Workflow Tests: DailyRetentionSweepWorkflow
# =============================================================================


@pytest.mark.asyncio
async def test_sla_violation_test_workflow_detects_alerts_and_purges():
    """The SLA Violation Test (from Brief):

    Seeds a repository marked inactive 48 hours ago with 10 rows in embeddings.
    Executes DailyRetentionSweepWorkflow manually.
    Asserts that the workflow detects the 10 orphaned rows, emits an alert,
    and successfully re-triggers the purge activity to clean them up.
    """
    repo_id = str(uuid.uuid4())
    audit_calls = []
    alert_calls = []
    purge_calls = []

    @activity.defn(name="audit_orphaned_data_activity")
    async def mock_audit(payload: dict | None = None) -> dict:
        audit_calls.append(payload)
        return {
            "status": "success",
            "cutoff": (datetime.now(UTC) - timedelta(hours=24)).isoformat(),
            "violations_found": True,
            "orphaned_repos": [
                {
                    "repo_id": repo_id,
                    "org_id": None,
                    "embeddings_count": 10,
                    "code_embeddings_count": 0,
                    "disk_folders": [],
                    "reason": "10 embeddings row(s)",
                }
            ],
            "orphaned_orgs": [],
            "orphaned_repo_ids": [repo_id],
            "orphaned_org_ids": [],
        }

    @activity.defn(name="emit_retention_alert_activity")
    async def mock_alert(payload: dict) -> dict:
        alert_calls.append(payload)
        return {
            "status": "alert_emitted",
            "severity": "critical",
            "message": f"Critical alert for repo {repo_id}",
            "orphaned_repo_ids": payload["orphaned_repo_ids"],
            "orphaned_org_ids": payload["orphaned_org_ids"],
        }

    @activity.defn(name="purge_repo_data_activity")
    async def mock_purge_repo(payload: dict | str) -> dict:
        purge_calls.append(payload)
        return {
            "status": "success",
            "repo_id": repo_id,
            "embeddings_deleted": 10,
            "code_embeddings_deleted": 0,
            "files_cleaned": [],
            "repo_deactivated": True,
        }

    @activity.defn(name="purge_org_data_activity")
    async def mock_purge_org(payload: dict) -> dict:
        return {"status": "success"}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-retention-sweep-tq-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[DailyRetentionSweepWorkflow],
            activities=[mock_audit, mock_alert, mock_purge_repo, mock_purge_org],
        ):
            handle = await env.client.start_workflow(
                DailyRetentionSweepWorkflow.run,
                {"cutoff_hours": 24},
                id=f"retention-sweep-test-{uuid.uuid4()}",
                task_queue=task_queue,
            )
            result = await handle.result()

    # 1. Assert workflow succeeded and detected violations
    assert result["status"] == "success"
    assert result["violations_detected"] is True
    assert result["alert_emitted"] is True

    # 2. Assert alert was triggered containing specific repo_id
    assert len(alert_calls) == 1
    assert alert_calls[0]["orphaned_repo_ids"] == [repo_id]
    assert result["alert"]["orphaned_repo_ids"] == [repo_id]

    # 3. Assert purge activity was invoked to clean up the 10 orphaned rows
    assert len(purge_calls) == 1
    assert purge_calls[0]["repo_id"] == repo_id
    assert len(result["remediation"]["repo_purges"]) == 1
    assert result["remediation"]["repo_purges"][0]["embeddings_deleted"] == 10


@pytest.mark.asyncio
async def test_workflow_runs_cleanly_when_no_violations():
    """When audit finds no violations, no alerts or purges are performed."""
    alert_calls = []
    purge_calls = []

    @activity.defn(name="audit_orphaned_data_activity")
    async def mock_clean_audit(payload: dict | None = None) -> dict:
        return {
            "status": "success",
            "cutoff": (datetime.now(UTC) - timedelta(hours=24)).isoformat(),
            "violations_found": False,
            "orphaned_repos": [],
            "orphaned_orgs": [],
            "orphaned_repo_ids": [],
            "orphaned_org_ids": [],
        }

    @activity.defn(name="emit_retention_alert_activity")
    async def mock_alert(payload: dict) -> dict:
        alert_calls.append(payload)
        return {}

    @activity.defn(name="purge_repo_data_activity")
    async def mock_purge_repo(payload: dict | str) -> dict:
        purge_calls.append(payload)
        return {}

    @activity.defn(name="purge_org_data_activity")
    async def mock_purge_org(payload: dict) -> dict:
        return {}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"test-clean-tq-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[DailyRetentionSweepWorkflow],
            activities=[mock_clean_audit, mock_alert, mock_purge_repo, mock_purge_org],
        ):
            handle = await env.client.start_workflow(
                DailyRetentionSweepWorkflow.run,
                id=f"clean-retention-test-{uuid.uuid4()}",
                task_queue=task_queue,
            )
            result = await handle.result()

    assert result["status"] == "success"
    assert result["violations_detected"] is False
    assert result["alert_emitted"] is False
    assert len(alert_calls) == 0
    assert len(purge_calls) == 0
    assert result["remediation"]["repo_purges"] == []
    assert result["remediation"]["org_purges"] == []


# =============================================================================
# 3. Temporal Schedule Registration Tests
# =============================================================================


def _mock_schedule_client(already_running: bool):
    client = MagicMock()
    if already_running:
        client.create_schedule = AsyncMock(side_effect=ScheduleAlreadyRunningError())
        handle = MagicMock()
        handle.update = AsyncMock()
        client.get_schedule_handle.return_value = handle
    else:
        client.create_schedule = AsyncMock()
        client.get_schedule_handle = MagicMock(side_effect=AssertionError("should not be called"))
    return client


@pytest.mark.asyncio
async def test_ensure_daily_retention_sweep_schedule_creates_daily_cron():
    """Verifies daily schedule creation with 0 0 * * * cron and SKIP overlap policy."""
    client = _mock_schedule_client(already_running=False)

    await ensure_daily_retention_sweep_schedule(client, task_queue="test-tq")

    client.create_schedule.assert_awaited_once()
    args = client.create_schedule.await_args.args
    assert args[0] == RETENTION_SWEEP_SCHEDULE_ID
    schedule = args[1]
    assert schedule.spec.cron_expressions == [RETENTION_SWEEP_CRON]
    assert schedule.policy.overlap == ScheduleOverlapPolicy.SKIP
    assert schedule.action.task_queue == "test-tq"


@pytest.mark.asyncio
async def test_ensure_daily_retention_sweep_schedule_updates_existing():
    """Verifies schedule is updated idempotently when already existing."""
    client = _mock_schedule_client(already_running=True)

    await ensure_daily_retention_sweep_schedule(client, task_queue="test-tq")

    client.get_schedule_handle.assert_called_once_with(RETENTION_SWEEP_SCHEDULE_ID)
    handle = client.get_schedule_handle.return_value
    handle.update.assert_awaited_once()


# =============================================================================
# 4. Compatibility Shims & Worker Registration Tests
# =============================================================================


def test_compatibility_shims_and_main_importable():
    """Verifies that apps/workers/temporal compatibility shims re-export workflow and activities."""
    repo_root = Path(__file__).resolve().parents[3]
    if str(repo_root) not in sys.path:
        sys.path.insert(0, str(repo_root))

    import apps.workers.temporal.activities.audit_activities as worker_audit_activities
    import apps.workers.temporal.main as worker_main
    import apps.workers.temporal.workflows.retention_cron as worker_retention_cron

    assert hasattr(worker_retention_cron, "DailyRetentionSweepWorkflow")
    assert hasattr(worker_retention_cron, "ensure_daily_retention_sweep_schedule")
    assert hasattr(worker_retention_cron, "RETENTION_SWEEP_CRON")
    assert hasattr(worker_audit_activities, "audit_orphaned_data_activity")
    assert hasattr(worker_audit_activities, "emit_retention_alert_activity")
    assert hasattr(worker_main, "DailyRetentionSweepWorkflow")
    assert hasattr(worker_main, "ensure_daily_retention_sweep_schedule")
    assert hasattr(worker_main, "run_ingestion_worker")
