"""Task 152: deep /health failure-path tests (no infra required)."""

import httpx
import pytest

import app.main as main_module
from app.main import app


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


def test_worker_health_snapshot_reports_polling():
    from app.workers import worker_health

    # Unknown worker: not polling -> error, no sensitive fields.
    worker_health._state.update({"polling": False, "last_heartbeat": 0.0})
    snap = worker_health.health_snapshot()
    assert snap["status"] == "error"
    assert "address" not in snap
    assert "url" not in snap

    worker_health.mark_polling(task_queue="tq", temporal_address="addr")
    snap = worker_health.health_snapshot()
    assert snap["status"] == "ok"
    assert snap["polling"] is True
    worker_health.mark_stopped()
