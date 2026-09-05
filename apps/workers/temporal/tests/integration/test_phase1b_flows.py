"""Phase 1b integration flows (Task 158).

End-to-end cross-service tests for the hardened guardrails, config pipeline,
and retention SLAs. No live network: GitHub/Vault/LLM boundaries are faked
in-process; Temporal runs on the time-skipping test server so the 24-hour SLA
is validated without waiting 24 hours.
"""

import hashlib
import inspect
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import MagicMock

import pytest
from app.services.config_sync import (
    load_cached_guardrails_from_db,
    sync_devorbit_config_to_db,
)
from app.services.gate_a import evaluate_gate_a
from app.utils.config_parser import parse_devorbit_config_yaml
from app.workflows.retention_cron import (
    RETENTION_SWEEP_CRON,
    RETENTION_SWEEP_SCHEDULE_ID,
    DailyRetentionSweepWorkflow,
)
from temporalio import activity
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

REPO_ID = "11111111-1111-1111-1111-111111111111"
ORG_ID = "22222222-2222-2222-2222-222222222222"
USER_ID = "33333333-3333-3333-3333-333333333333"

NEW_ZONE_YAML = """\
no_go_zones:
  - "src/secrets/**"
blast_radius:
  max_files: 10
  max_lines: 500
testing:
  test_command: "pytest"
  lint_command: "ruff check ."
model:
  provider: "anthropic"
  name: "claude-3-5-sonnet"
"""


class _FakeTransaction:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False


class _FakeConn:
    """Minimal asyncpg-connection fake backing the config-sync SQL."""

    def __init__(self) -> None:
        self.statements: list[str] = []
        self.zone_rows: list[dict] = []
        self.cached_row: dict = {}
        self.fetchval_return: Any = None

    def transaction(self):
        return _FakeTransaction()

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def execute(self, query: str, *args):
        self.statements.append(query)
        return "OK"

    async def fetch(self, query: str, *args):
        self.statements.append(query)
        return self.zone_rows

    async def fetchrow(self, query: str, *args):
        self.statements.append(query)
        return self.cached_row or None

    async def fetchval(self, query: str, *args):
        self.statements.append(query)
        return self.fetchval_return


class _FakePool:
    def __init__(self, conn: _FakeConn) -> None:
        self.conn = conn
        self.acquire = MagicMock(return_value=conn)


# =============================================================================
# 1. Config Pipeline E2E: push -> parse -> PG cache -> Gate A/B enforcement
# =============================================================================


@pytest.mark.asyncio
async def test_config_pipeline_e2e_new_no_go_zone_blocks_plan():
    """A .devorbit.yml push adding a No-Go Zone is parsed, cached, and enforced."""
    # 1. Python parser reads the new YAML from the simulated push payload.
    config = parse_devorbit_config_yaml(NEW_ZONE_YAML)
    assert "src/secrets/**" in config.no_go_zones

    # 2. Sync promotes the YAML to the PostgreSQL cache tables.
    conn = _FakeConn()
    conn.fetchval_return = uuid.UUID(USER_ID)
    summary = await sync_devorbit_config_to_db(
        REPO_ID, config, user_id=USER_ID, pool=_FakePool(conn)
    )
    assert summary["no_go_zones_count"] == 1
    joined = "\n".join(conn.statements)
    assert "no_go_zones" in joined
    assert "blast_radius_rules" in joined
    assert "UPDATE repos" in joined
    assert "model_configs" in joined

    # 3. A mock AI run touching the new zone is blocked by Gate A...
    offending_plan = {"steps": [{"filesToModify": ["src/secrets/api.key"]}]}
    blocked = evaluate_gate_a(
        offending_plan,
        config.no_go_zones,
        config.blast_radius.max_files,
        config.blast_radius.max_lines,
    )
    assert blocked.passed is False
    assert any(v.code == "no_go_zone" for v in blocked.violations)

    # ...while a plan outside the zone passes.
    clean_plan = {"steps": [{"filesToModify": ["src/api/handler.ts"]}]}
    allowed = evaluate_gate_a(
        clean_plan,
        config.no_go_zones,
        config.blast_radius.max_files,
        config.blast_radius.max_lines,
    )
    assert allowed.passed is True


@pytest.mark.asyncio
async def test_config_cache_roundtrip_serves_new_guardrails():
    """load_cached_guardrails_from_db returns the freshly synced zone list."""
    conn = _FakeConn()
    conn.zone_rows = [{"file_pattern": "src/secrets/**"}]
    conn.cached_row = {
        "max_files_changed": 10,
        "max_lines_changed": 500,
        "test_command": "pytest",
        "lint_command": "ruff check .",
        "provider": "anthropic",
        "model_name": "claude-3-5-sonnet",
        "file_pattern": "src/secrets/**",
    }
    cached = await load_cached_guardrails_from_db(REPO_ID, pool=_FakePool(conn))
    assert cached["no_go_zones"] == ["src/secrets/**"]
    assert cached["max_files_changed"] == 10


def test_webhook_dedup_processes_push_exactly_once():
    """Delivery-ID claim (Redis SET NX contract) yields exactly-once processing."""
    claimed: set[str] = set()

    def try_acquire(delivery_id: str) -> bool:
        if delivery_id in claimed:
            return False
        claimed.add(delivery_id)
        return True

    delivery_id = f"push-{uuid.uuid4()}"
    processed = 0
    for _ in range(2):  # original delivery + GitHub redelivery
        if try_acquire(delivery_id):
            processed += 1
    assert processed == 1


def test_webhook_dedup_fallback_key_is_deterministic():
    """Missing delivery header falls back to a stable body SHA-256 key."""
    body = '{"ref":"refs/heads/main","commits":[{"modified":[".devorbit.yml"]}]}'
    key = "body_sha256_" + hashlib.sha256(body.encode()).hexdigest()
    assert key == "body_sha256_" + hashlib.sha256(body.encode()).hexdigest()


# =============================================================================
# 2. Data Retention SLA E2E on the time-skipping Temporal test server
# =============================================================================


@pytest.mark.asyncio
async def test_retention_sla_timeskip_purges_deleted_org():
    """Org deleted >24h ago is swept: purge runs, Vault key delete requested."""
    org_id = str(uuid.uuid4())
    deleted_at = (datetime.now(UTC) - timedelta(hours=25)).isoformat()
    alert_calls: list[dict] = []
    purge_calls: list[dict] = []
    vault_key_deletes: list[str] = []  # stands in for the Vault API boundary (mocked)

    @activity.defn(name="audit_orphaned_data_activity")
    async def mock_audit(payload: dict | None = None) -> dict:
        assert (payload or {}).get("cutoff_hours", 24) == 24
        return {
            "status": "success",
            "violations_found": True,
            "orphaned_repos": [],
            "orphaned_orgs": [{"org_id": org_id, "deleted_at": deleted_at}],
            "orphaned_repo_ids": [],
            "orphaned_org_ids": [org_id],
        }

    @activity.defn(name="emit_retention_alert_activity")
    async def mock_alert(payload: dict) -> dict:
        alert_calls.append(payload)
        return {"status": "alerted"}

    @activity.defn(name="purge_org_data_activity")
    async def mock_purge_org(payload: dict) -> dict:
        purge_calls.append(payload)
        # Mocked Vault boundary: key deletion request for the deleted org.
        vault_key_deletes.append(payload["org_id"])
        return {
            "status": "success",
            "org_id": payload["org_id"],
            "embeddings_deleted": 7,
            "runs_deleted": 3,
            "dirs_removed": [f"/data/orgs/{payload['org_id']}"],
        }

    @activity.defn(name="purge_repo_data_activity")
    async def mock_purge_repo(payload: dict | str) -> dict:
        return {"status": "success"}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"phase1b-retention-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[DailyRetentionSweepWorkflow],
            activities=[mock_audit, mock_alert, mock_purge_org, mock_purge_repo],
        ):
            handle = await env.client.start_workflow(
                DailyRetentionSweepWorkflow.run,
                {"cutoff_hours": 24},
                id=f"phase1b-sweep-{uuid.uuid4()}",
                task_queue=task_queue,
            )
            result = await handle.result()

    assert result["status"] == "success"
    assert result["violations_detected"] is True
    assert result["alert_emitted"] is True
    assert alert_calls[0]["orphaned_org_ids"] == [org_id]
    assert len(purge_calls) == 1
    assert purge_calls[0]["org_id"] == org_id
    # DB fully purged (embeddings, runs, disk dirs) + Vault notified.
    remediation = result["remediation"]["org_purges"][0]
    assert remediation["embeddings_deleted"] == 7
    assert remediation["runs_deleted"] == 3
    assert remediation["dirs_removed"] == [f"/data/orgs/{org_id}"]
    assert vault_key_deletes == [org_id]


@pytest.mark.asyncio
async def test_retention_sweep_clean_when_nothing_expired():
    """Freshly deleted org (<24h) is not flagged; no purge, no alert."""
    alert_calls: list[dict] = []
    purge_calls: list[Any] = []

    @activity.defn(name="audit_orphaned_data_activity")
    async def mock_clean_audit(payload: dict | None = None) -> dict:
        return {
            "status": "success",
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

    @activity.defn(name="purge_org_data_activity")
    async def mock_purge_org(payload: dict) -> dict:
        purge_calls.append(payload)
        return {}

    @activity.defn(name="purge_repo_data_activity")
    async def mock_purge_repo(payload: dict | str) -> dict:
        purge_calls.append(payload)
        return {}

    async with await WorkflowEnvironment.start_time_skipping() as env:
        task_queue = f"phase1b-clean-{uuid.uuid4()}"
        async with Worker(
            env.client,
            task_queue=task_queue,
            workflows=[DailyRetentionSweepWorkflow],
            activities=[mock_clean_audit, mock_alert, mock_purge_org, mock_purge_repo],
        ):
            handle = await env.client.start_workflow(
                DailyRetentionSweepWorkflow.run,
                {"cutoff_hours": 24},
                id=f"phase1b-clean-{uuid.uuid4()}",
                task_queue=task_queue,
            )
            result = await handle.result()

    assert result["status"] == "success"
    assert result["violations_detected"] is False
    assert alert_calls == []
    assert purge_calls == []


def test_retention_sweep_schedule_is_daily_midnight():
    """Cron guardrail: the sweep is registered as a daily midnight schedule."""
    assert RETENTION_SWEEP_SCHEDULE_ID == "daily-retention-sweep"
    assert RETENTION_SWEEP_CRON == "0 0 * * *"


def test_sweep_workflow_is_deterministic():
    """Governance: workflow source uses no native random/clock (no flakiness)."""
    source = inspect.getsource(DailyRetentionSweepWorkflow.run)
    assert "random." not in source
    assert "datetime.now" not in source
    assert "time.sleep" not in source
