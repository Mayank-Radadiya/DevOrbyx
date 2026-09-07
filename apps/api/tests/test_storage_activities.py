"""Tests for SOC 2 log-archive storage activities (Task 184)."""

import gzip
import json
import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest

from app.activities.storage_activities import (
    UploadFailedError,
    extract_archivable_batches_activity,
    purge_archived_batches_activity,
    upload_archive_batch_activity,
)

TEST_ORG = "11111111-1111-1111-1111-111111111111"


@pytest.fixture(autouse=True)
def _no_heartbeat():
    """activity.heartbeat() requires a worker context; stub it out."""
    with patch("app.activities.storage_activities.activity.heartbeat"):
        yield


def _mock_pool_with_conn(conn: MagicMock) -> MagicMock:
    """Pool mock whose acquire() yields `conn` via async context manager."""
    pool = MagicMock()
    ctx = AsyncMock()
    ctx.__aenter__.return_value = conn
    ctx.__aexit__.return_value = False
    pool.acquire.return_value = ctx
    return pool


def _old_dt(days: int = 91) -> datetime:
    return datetime.now(UTC) - timedelta(days=days)


# ---------------------------------------------------------------------------
# extract_archivable_batches_activity
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_extract_groups_old_rows_by_org_and_month():
    """Rows older than the cutoff are partitioned by org_id and YYYY-MM."""
    old = _old_dt()  # created_at within previous month

    async def fake_fetch(sql, *args):
        if "audit_logs" in sql:
            return [
                {
                    "org_id": uuid.UUID(TEST_ORG),
                    "year": old.year,
                    "month": old.month,
                    "row_count": 3,
                }
            ]
        if "compliance_logs" in sql:
            return [
                {
                    "org_id": "system",
                    "year": old.year,
                    "month": old.month,
                    "row_count": 1,
                }
            ]
        return []

    conn = MagicMock()
    conn.fetch = AsyncMock(side_effect=fake_fetch)
    pool = _mock_pool_with_conn(conn)

    with patch(
        "app.activities.storage_activities.get_db_pool",
        new=AsyncMock(return_value=pool),
    ):
        batches = await extract_archivable_batches_activity({"retention_days": 90})

    assert batches == [
        {
            "source": "audit_logs",
            "org_id": TEST_ORG,
            "year": old.year,
            "month": old.month,
            "row_count": 3,
        },
        {
            "source": "compliance_logs",
            "org_id": "system",
            "year": old.year,
            "month": old.month,
            "row_count": 1,
        },
    ]


@pytest.mark.asyncio
async def test_extract_returns_empty_when_nothing_old():
    """Empty batch edge case: no uploads, no empty S3 files, no DELETE queries."""
    conn = MagicMock()
    conn.fetch = AsyncMock(return_value=[])
    pool = _mock_pool_with_conn(conn)

    with patch(
        "app.activities.storage_activities.get_db_pool",
        new=AsyncMock(return_value=pool),
    ):
        batches = await extract_archivable_batches_activity({"retention_days": 90})

    assert batches == []
    assert conn.fetch.await_count == 2  # audit_logs + compliance_logs


# ---------------------------------------------------------------------------
# upload_archive_batch_activity
# ---------------------------------------------------------------------------


class _FakeAsyncClient:
    """Minimal httpx.AsyncClient stand-in whose put() is scriptable."""

    def __init__(self, response: httpx.Response) -> None:
        self.put = AsyncMock(return_value=response)

    async def __aenter__(self) -> "_FakeAsyncClient":
        return self

    async def __aexit__(self, *exc_info) -> bool:
        return False


def _old_row() -> dict:
    return {
        "id": uuid.uuid4(),
        "org_id": uuid.UUID(TEST_ORG),
        "action": "repo.create",
        "target_type": "repo",
        "target_id": "acme/web",
        "metadata": {"reason": "x"},
        "created_at": _old_dt(),
    }


@pytest.mark.asyncio
async def test_upload_batch_writes_jsonl_gz_and_returns_etag():
    """Compresses rows to JSON Lines, PUTs to S3, and verifies the ETag."""
    row = _old_row()
    conn = MagicMock()
    conn.fetch = AsyncMock(return_value=[row])
    pool = _mock_pool_with_conn(conn)

    response = httpx.Response(200, headers={"ETag": '"abc123"'})
    fake_client = _FakeAsyncClient(response)

    with (
        patch(
            "app.activities.storage_activities.get_db_pool",
            new=AsyncMock(return_value=pool),
        ),
        patch(
            "app.activities.storage_activities.httpx.AsyncClient",
            return_value=fake_client,
        ),
    ):
        res = await upload_archive_batch_activity(
            {
                "source": "audit_logs",
                "org_id": TEST_ORG,
                "year": row["created_at"].year,
                "month": row["created_at"].month,
                "retention_days": 90,
            }
        )

    assert res["uploaded"] is True
    assert res["etag"] == '"abc123"'
    assert res["row_ids"] == [str(row["id"])]
    assert res["key"].startswith(f"audit-logs/org_{TEST_ORG}/")
    assert res["key"].endswith("logs.jsonl.gz")

    # The uploaded body must be a gzip-compressed JSONL containing the row.
    put_call = fake_client.put.await_args
    body = put_call.kwargs["content"]
    assert body[:2] == b"\x1f\x8b"  # gzip magic bytes
    lines = gzip.decompress(body).decode().strip().splitlines()
    assert len(lines) == 1
    assert json.loads(lines[0])["action"] == "repo.create"
    url = put_call.args[0]
    assert "X-Amz-Signature=" in url


@pytest.mark.asyncio
async def test_upload_batch_raises_UploadFailedError_on_http_error():
    """Non-200 from S3 must raise UploadFailedError so DELETE never runs."""
    row = _old_row()
    conn = MagicMock()
    conn.fetch = AsyncMock(return_value=[row])
    pool = _mock_pool_with_conn(conn)

    response = httpx.Response(500, text="Service Unavailable")
    fake_client = _FakeAsyncClient(response)

    with (
        patch(
            "app.activities.storage_activities.get_db_pool",
            new=AsyncMock(return_value=pool),
        ),
        patch(
            "app.activities.storage_activities.httpx.AsyncClient",
            return_value=fake_client,
        ),
        pytest.raises(UploadFailedError, match="abc123.*etag|etag|upload"),
    ):
        await upload_archive_batch_activity(
            {
                "source": "audit_logs",
                "org_id": TEST_ORG,
                "year": row["created_at"].year,
                "month": row["created_at"].month,
                "retention_days": 90,
            }
        )


@pytest.mark.asyncio
async def test_upload_batch_skips_empty_partition():
    """No rows re-fetched => no empty file is created and nothing is marked uploaded."""
    conn = MagicMock()
    conn.fetch = AsyncMock(return_value=[])
    pool = _mock_pool_with_conn(conn)

    with (
        patch(
            "app.activities.storage_activities.get_db_pool",
            new=AsyncMock(return_value=pool),
        ),
        patch(
            "app.activities.storage_activities.httpx.AsyncClient",
            return_value=_FakeAsyncClient(httpx.Response(200, headers={"ETag": '"x"'})),
        ) as async_client,
    ):
        res = await upload_archive_batch_activity(
            {
                "source": "audit_logs",
                "org_id": TEST_ORG,
                "year": 2026,
                "month": 1,
                "retention_days": 90,
            }
        )

    assert res["uploaded"] is False
    assert res["etag"] is None
    assert res["row_ids"] == []
    async_client.assert_not_called()


# ---------------------------------------------------------------------------
# purge_archived_batches_activity
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_purge_deletes_only_confirmed_upload_ids():
    """DELETE executes only for uploads with a verified ETag; skips unconfirmed."""
    conn = MagicMock()
    conn.execute = AsyncMock(return_value="DELETE 2")
    pool = _mock_pool_with_conn(conn)

    confirmed_id = str(uuid.uuid4())
    unconfirmed_id = str(uuid.uuid4())

    with patch(
        "app.activities.storage_activities.get_db_pool",
        new=AsyncMock(return_value=pool),
    ):
        res = await purge_archived_batches_activity(
            {
                "uploads": [
                    {
                        "source": "audit_logs",
                        "uploaded": True,
                        "etag": '"abc"',
                        "row_ids": [confirmed_id],
                    },
                    # Never uploaded / failed: must NOT be deleted.
                    {
                        "source": "audit_logs",
                        "uploaded": False,
                        "etag": None,
                        "row_ids": [unconfirmed_id],
                    },
                    {
                        "source": "compliance_logs",
                        "uploaded": True,
                        "etag": '"def"',
                        "row_ids": [str(uuid.uuid4())],
                    },
                ]
            }
        )

    assert res["status"] == "success"
    assert res["deleted"] == {"audit_logs": 2, "compliance_logs": 2}

    # Only two DELETEs ran (confirmed audit + compliance); unconfirmed skipped.
    assert conn.execute.await_count == 2
    sql, ids = conn.execute.await_args_list[0].args
    assert sql.startswith("DELETE FROM audit_logs WHERE id = ANY($1::uuid[])")
    assert unconfirmed_id not in ids
