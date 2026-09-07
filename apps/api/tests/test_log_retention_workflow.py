"""Tests for the SOC 2 audit-log retention workflow (Task 184)."""

from unittest.mock import patch

import pytest

from app.activities.storage_activities import UploadFailedError
from app.workflows.log_retention_workflow import LogRetentionWorkflow

TEST_ORG = "11111111-1111-1111-1111-111111111111"


@pytest.mark.asyncio
async def test_archive_transaction_upload_failure_never_purges():
    """The critical contract: if S3 upload fails, the SQL DELETE never executes.

    The workflow aborts on UploadFailedError and the purge activity is never
    invoked, so archived rows remain in PostgreSQL for the next retry block.
    """
    executed: list[str] = []

    async def fake_execute_activity(activity_fn, payload, **kwargs):
        name = getattr(activity_fn, "__name__", str(activity_fn))
        executed.append(name)
        if name == "extract_archivable_batches_activity":
            return [
                {
                    "source": "audit_logs",
                    "org_id": TEST_ORG,
                    "year": 2026,
                    "month": 6,
                }
            ]
        if name == "upload_archive_batch_activity":
            raise UploadFailedError("S3 PUT failed: connection reset")
        if name == "purge_archived_batches_activity":
            raise AssertionError("purge must never run after a failed upload")
        return {"status": "success"}

    wf = LogRetentionWorkflow()
    with (
        patch("temporalio.workflow.execute_activity", side_effect=fake_execute_activity),
        pytest.raises(UploadFailedError, match="connection reset"),
    ):
        await wf.run({})

    assert executed == [
        "extract_archivable_batches_activity",
        "upload_archive_batch_activity",
    ]
    assert "purge_archived_batches_activity" not in executed


@pytest.mark.asyncio
async def test_workflow_purges_only_after_confirmed_uploads():
    """Happy path: batches archive, then purge runs with the confirmed uploads."""
    executed: list[str] = []
    captured: dict[str, object] = {}

    async def fake_execute_activity(activity_fn, payload, **kwargs):
        name = getattr(activity_fn, "__name__", str(activity_fn))
        executed.append(name)
        captured[name] = payload
        if name == "extract_archivable_batches_activity":
            return [
                {
                    "source": "audit_logs",
                    "org_id": TEST_ORG,
                    "year": 2026,
                    "month": 6,
                },
                {
                    "source": "compliance_logs",
                    "org_id": "system",
                    "year": 2026,
                    "month": 6,
                },
            ]
        if name == "upload_archive_batch_activity":
            return {
                "source": payload["source"],
                "key": f"audit-logs/{TEST_ORG or payload.get('org_id')}/2026/06/logs.jsonl.gz",
                "uploaded": True,
                "etag": f'"etag-{payload["source"]}"',
                "row_ids": [f"row-{payload['source']}"],
            }
        if name == "purge_archived_batches_activity":
            return {"status": "success", "deleted": {"audit_logs": 1, "compliance_logs": 1}}
        return {"status": "success"}

    wf = LogRetentionWorkflow()
    with patch("temporalio.workflow.execute_activity", side_effect=fake_execute_activity):
        res = await wf.run({"retention_days": 90})

    assert res["status"] == "success"
    assert res["archived_files"] == 2
    assert executed[-1] == "purge_archived_batches_activity"
    uploads = captured["purge_archived_batches_activity"]["uploads"]
    assert len(uploads) == 2
    assert all(u["etag"] for u in uploads)


@pytest.mark.asyncio
async def test_workflow_gracefully_exits_on_empty_batch():
    """No logs crossed the threshold => exit early, touch neither S3 nor SQL."""
    executed: list[str] = []

    async def fake_execute_activity(activity_fn, payload, **kwargs):
        name = getattr(activity_fn, "__name__", str(activity_fn))
        executed.append(name)
        if name == "extract_archivable_batches_activity":
            return []
        return {"status": "success"}

    wf = LogRetentionWorkflow()
    with patch("temporalio.workflow.execute_activity", side_effect=fake_execute_activity):
        res = await wf.run({})

    assert res["empty_batch"] is True
    assert res["archived_files"] == 0
    assert executed == ["extract_archivable_batches_activity"]
