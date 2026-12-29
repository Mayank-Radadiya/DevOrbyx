"""Task 152: deep /health failure-path tests (no infra required)."""

import asyncio
from http.client import HTTPResponse
from io import BytesIO
from unittest.mock import AsyncMock, MagicMock

import httpx
import pytest

import app.main as main_module
from app.main import app
from app.workers import ingestion_worker, worker_health


@pytest.mark.asyncio
async def test_health_ok_when_all_deps_up(monkeypatch):
    async def ok():
        return True

    monkeypatch.setattr(main_module, "_check_db", ok)
    monkeypatch.setattr(main_module, "_check_redis", ok)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "db": "ok", "redis": "ok"}


@pytest.mark.asyncio
async def test_health_503_and_no_leak_when_db_down(monkeypatch):
    async def db_down():
        return False

    async def redis_ok():
        return True

    monkeypatch.setattr(main_module, "_check_db", db_down)
    monkeypatch.setattr(main_module, "_check_redis", redis_ok)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/health")
    assert resp.status_code == 503
    body = resp.json()
    assert body["status"] == "error"
    assert body["db"] == "error"
    raw = resp.text.lower()
    assert "traceback" not in raw
    assert "asyncpg" not in raw
    assert "postgresql://" not in raw


@pytest.mark.asyncio
async def test_health_redis_probe_503_without_leak(monkeypatch):
    async def redis_down():
        return False

    monkeypatch.setattr(main_module, "_check_redis", redis_down)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/health/redis")
    assert resp.status_code == 503
    assert resp.json()["status"] == "error"
    raw = resp.text.lower()
    assert "traceback" not in raw
    assert "redis://" not in raw


def test_worker_health_snapshot_reports_polling() -> None:
    # Unknown worker: not polling -> error, no sensitive fields.
    worker_health.mark_stopped()
    snap = worker_health.health_snapshot()
    assert snap["status"] == "error"
    assert "address" not in snap
    assert "url" not in snap

    worker_health.mark_started(())
    worker_health.mark_heartbeat(polling=True)
    snap = worker_health.health_snapshot()
    assert snap["status"] == "ok"
    assert snap["polling"] is True
    worker_health.mark_stopped()


def _worker_probe(path: str) -> httpx.Response:
    connection = MagicMock()
    connection.makefile.return_value = BytesIO(f"GET {path} HTTP/1.0\r\n\r\n".encode())
    worker_health._Handler(connection, ("127.0.0.1", 0), MagicMock())
    wire_response = b"".join(call.args[0] for call in connection.sendall.call_args_list)
    response_socket = MagicMock()
    response_socket.makefile.return_value = BytesIO(wire_response)
    response = HTTPResponse(response_socket)
    response.begin()
    return httpx.Response(response.status, content=response.read(), headers=response.getheaders())


@pytest.fixture(autouse=True)
def _reset_worker_health() -> None:
    worker_health.mark_stopped()


@pytest.mark.parametrize("path", ["/health", "/health/live", "/health/ready"])
def test_worker_health_fresh_stale_and_stopped(path: str, monkeypatch: pytest.MonkeyPatch) -> None:
    now = 100.0
    monkeypatch.setattr(worker_health, "monotonic", lambda: now)
    worker_health.mark_started(())
    worker_health.mark_heartbeat(polling=True)

    now = 159.99
    fresh = _worker_probe(path)
    assert fresh.status_code == 200
    assert fresh.json()["status"] == "ok"

    now = 160.0
    assert _worker_probe(path).status_code == 503

    worker_health.mark_heartbeat(polling=True)
    worker_health.mark_stopped()
    assert _worker_probe(path).status_code == 503


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "failed_schedule",
    [
        "daily-repo-metrics",
        "data-retention-daily",
        "daily-retention-sweep",
        "budget-period-rotation",
        "audit-log-archive-daily",
        "bigquery-sync-hourly",
    ],
)
async def test_worker_schedule_failure_degrades_readiness_until_retry_succeeds(
    failed_schedule: str, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    secret = "https://probe-user:probe-password@example.test/?token=probe-token"
    allow_retry = asyncio.Event()
    shutdown_event = asyncio.Event()
    drained = asyncio.Event()
    registered = set()
    client = MagicMock()
    worker = MagicMock()
    worker.is_running = False

    async def fake_create_schedule(schedule_id: str, _schedule: object) -> object:
        if not registered:
            assert _worker_probe("/health/live").status_code == 200
            startup = _worker_probe("/health")
            assert startup.status_code == 503
            assert startup.json()["polling"] is False
            assert startup.json()["schedules"][schedule_id]["status"] == "pending"
        if schedule_id == failed_schedule and not allow_retry.is_set():
            raise RuntimeError(f"schedule registration rejected: {secret}")
        registered.add(schedule_id)
        return object()

    async def fake_run() -> None:
        assert _worker_probe("/health/ready").status_code == 503
        worker.is_running = True
        while not _worker_probe("/health/live").json()["polling"]:
            await asyncio.sleep(0.001)
        assert _worker_probe("/health/live").status_code == 200
        for path in ("/health", "/health/ready", "/health/live"):
            response = _worker_probe(path)
            assert response.status_code == (200 if path == "/health/live" else 503)
            snapshot = response.json()
            assert snapshot["schedules"][failed_schedule] == {
                "status": "failed",
                "reason": "registration_failed",
            }
            assert len(snapshot["schedules"]) == 6
            assert all(
                snapshot["schedules"][schedule_id]["status"] == "registered"
                for schedule_id in registered
            )
            assert "traceback" not in response.text.lower()
            assert "probe-password" not in response.text
            assert "probe-token" not in response.text
            assert "https://" not in response.text

        allow_retry.set()
        while _worker_probe("/health").status_code != 200:
            await asyncio.sleep(0.001)
        assert _worker_probe("/health/ready").status_code == 200
        assert _worker_probe("/health/live").status_code == 200
        assert _worker_probe("/health").json()["schedules"][failed_schedule] == {
            "status": "registered",
            "reason": None,
        }
        shutdown_event.set()
        await drained.wait()

    async def fake_shutdown() -> None:
        assert _worker_probe("/health/live").status_code == 200
        assert _worker_probe("/health/ready").status_code == 503
        drained.set()

    client.create_schedule = AsyncMock(side_effect=fake_create_schedule)
    worker.run = AsyncMock(side_effect=fake_run)
    worker.shutdown = AsyncMock(side_effect=fake_shutdown)
    monkeypatch.setattr(ingestion_worker.Client, "connect", AsyncMock(return_value=client))
    monkeypatch.setattr(ingestion_worker, "create_ingestion_worker", lambda *a, **kw: worker)
    monkeypatch.setattr(ingestion_worker, "start_health_server", MagicMock())
    monkeypatch.setattr(ingestion_worker, "SCHEDULE_RETRY_INTERVAL_SECONDS", 0.01, raising=False)

    await asyncio.wait_for(
        ingestion_worker.run_ingestion_worker(
            temporal_address=secret, task_queue=secret, shutdown_event=shutdown_event
        ),
        timeout=2,
    )
    assert failed_schedule in caplog.text
    assert "schedule registration rejected" in caplog.text
    assert _worker_probe("/health/live").status_code == 503
