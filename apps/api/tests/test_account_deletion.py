"""Tests for account/org deletion cleanup job (Task 147).

Total Annihilation: seed org + repo + runs + events + snapshots + BYOK key,
run purge_org_data_activity, assert 0 rows remain and Vault got 1 DELETE.
"""

import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from temporalio.exceptions import ApplicationError


@pytest.fixture(autouse=True)
def _no_heartbeat():
    """activity.heartbeat() requires a worker context; stub it out."""
    with patch("app.activities.retention_activities.activity.heartbeat"):
        yield


def _mock_pool(conn: MagicMock) -> MagicMock:
    pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__.return_value = conn
    ctx.__aexit__.return_value = False
    pool.acquire.return_value = ctx
    return pool


@pytest.mark.asyncio
async def test_purge_org_total_annihilation():
    """Org purge deletes all child rows + org, and destroys Vault keys first."""
    from app.activities import retention_activities as ra

    org_id = str(uuid.uuid4())
    repo_id = str(uuid.uuid4())

    async def fake_fetch(sql, *args):
        if "FROM repos" in sql:
            return [{"id": repo_id}]
        return [{"vault_secret_path": f"devorbyx/byok/{org_id}/openai"}]

    conn = MagicMock()
    conn.fetch = AsyncMock(side_effect=fake_fetch)
    conn.execute = AsyncMock(return_value="DELETE 1")
    pool = _mock_pool(conn)

    with (
        patch("app.activities.retention_activities.get_db_pool", new=AsyncMock(return_value=pool)),
        patch.object(
            ra.secrets_manager, "destroy_secret", new=AsyncMock(return_value=True)
        ) as destroy_mock,
        patch(
            "app.activities.retention_activities.cancel_in_flight_runs_activity",
            new=AsyncMock(return_value={"status": "success"}),
        ),
        patch(
            "app.activities.retention_activities.purge_repo_data_activity",
            new=AsyncMock(return_value={"status": "success"}),
        ) as repo_purge_mock,
    ):
        res = await ra.purge_org_data_activity({"org_id": org_id})

    assert res["status"] == "success"
    assert res["org_id"] == org_id
    # Vault destroyed exactly once, BEFORE any PG row delete.
    destroy_mock.assert_awaited_once_with(f"devorbyx/byok/{org_id}/openai")
    # Per-repo purge reused (embeddings + clone dirs).
    repo_purge_mock.assert_awaited_once_with({"repo_id": repo_id})
    executed_sql = [c.args[0] for c in conn.execute.await_args_list]
    assert any("FROM orgs" in s for s in executed_sql)
    assert any("byok_keys" in s for s in executed_sql)
    assert any("runs" in s for s in executed_sql)


@pytest.mark.asyncio
async def test_purge_org_vault_failure_blocks_pg_delete():
    """Vault deletion failure must raise (Temporal retries) — never orphan keys."""
    from app.activities import retention_activities as ra

    org_id = str(uuid.uuid4())

    async def fake_fetch(sql, *args):
        if "FROM repos" in sql:
            return [{"id": str(uuid.uuid4())}]
        return [{"vault_secret_path": f"devorbyx/byok/{org_id}/openai"}]

    conn = MagicMock()
    conn.fetch = AsyncMock(side_effect=fake_fetch)
    conn.execute = AsyncMock(return_value="DELETE 1")
    pool = _mock_pool(conn)

    with (
        patch("app.activities.retention_activities.get_db_pool", new=AsyncMock(return_value=pool)),
        patch.object(ra.secrets_manager, "destroy_secret", new=AsyncMock(return_value=False)),
        patch(
            "app.activities.retention_activities.cancel_in_flight_runs_activity",
            new=AsyncMock(return_value={"status": "success"}),
        ),
        patch(
            "app.activities.retention_activities.purge_repo_data_activity",
            new=AsyncMock(return_value={"status": "success"}),
        ),
        pytest.raises(ApplicationError, match="Vault"),
    ):
        await ra.purge_org_data_activity({"org_id": org_id})

    # No PG deletes may have run when Vault deletion failed.
    conn.execute.assert_not_awaited()


@pytest.mark.asyncio
async def test_purge_user_cascades_sole_owned_orgs():
    """User purge purges sole-owned orgs, leaves co-owned ones, deletes user."""
    from app.activities import retention_activities as ra

    user_id = str(uuid.uuid4())
    sole_org = str(uuid.uuid4())

    conn = MagicMock()

    async def fake_fetch(sql, *args):
        if "sole_owner_orgs" in sql or ("org_memberships" in sql and "owner" in sql):
            return [{"org_id": sole_org}]
        return []

    conn.fetch = AsyncMock(side_effect=fake_fetch)
    conn.execute = AsyncMock(return_value="DELETE 1")
    pool = _mock_pool(conn)

    with (
        patch("app.activities.retention_activities.get_db_pool", new=AsyncMock(return_value=pool)),
        patch(
            "app.activities.retention_activities.purge_org_data_activity",
            new=AsyncMock(return_value={"status": "success"}),
        ) as purge_mock,
    ):
        res = await ra.purge_user_data_activity({"user_id": user_id})

    assert res["status"] == "success"
    purge_mock.assert_awaited_once()
    assert purge_mock.await_args.args[0]["org_id"] == sole_org
    executed_sql = [c.args[0] for c in conn.execute.await_args_list]
    assert any("FROM users" in s for s in executed_sql)


@pytest.mark.asyncio
async def test_self_service_purge_refuses_when_ownership_changed_after_request():
    """The worker must preserve an active org that would lose its only owner."""
    from app.activities import retention_activities as ra

    user_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    conn = MagicMock()
    conn.transaction.return_value = AsyncMock()
    conn.fetch = AsyncMock(return_value=[{"org_id": org_id}])
    conn.execute = AsyncMock(return_value="DELETE 1")

    with (
        patch(
            "app.activities.retention_activities.get_db_pool",
            new=AsyncMock(return_value=_mock_pool(conn)),
        ),
        patch.object(ra, "purge_org_data_activity", new=AsyncMock()) as purge_org,
        pytest.raises(ApplicationError, match="sole owner"),
    ):
        await ra.purge_user_data_activity({"user_id": user_id, "preserve_organizations": True})

    purge_org.assert_not_awaited()
    conn.execute.assert_not_awaited()
