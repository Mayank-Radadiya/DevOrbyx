"""Task 153: pooled DATABASE_URL preference and pool sizing for asyncpg pool."""

from unittest.mock import AsyncMock, patch

import pytest

import app.core.database as database
from app.core.config import settings


@pytest.mark.asyncio
async def test_get_db_pool_prefers_pooled_url(monkeypatch):
    """Pooled URL wins over Vault/DATABASE_URL so serverless never exhausts connections."""
    monkeypatch.setattr(settings, "DATABASE_POOLED_URL", "postgresql://pooler:6432/devorbyx")
    monkeypatch.setattr(settings, "DATABASE_URL", "postgresql://direct:5432/devorbyx")
    database._db_pool = None
    with (
        patch.object(database.secrets_manager, "get_secret", AsyncMock(return_value=None)),
        patch.object(database.asyncpg, "create_pool", AsyncMock(return_value="pool")) as mk,
    ):
        pool = await database.get_db_pool()
        assert pool == "pool"
        assert mk.call_args.kwargs["dsn"] == "postgresql://pooler:6432/devorbyx"
        assert mk.call_args.kwargs["statement_cache_size"] == 0  # PgBouncer txn mode
        assert mk.call_args.kwargs["max_size"] == settings.DATABASE_POOL_MAX_SIZE
    database._db_pool = None


@pytest.mark.asyncio
async def test_get_db_pool_falls_back_to_database_url(monkeypatch):
    """Without pooled URL configured, DATABASE_URL is used unchanged."""
    monkeypatch.setattr(settings, "DATABASE_POOLED_URL", None)
    database._db_pool = None
    with (
        patch.object(database.secrets_manager, "get_secret", AsyncMock(return_value=None)),
        patch.object(database.asyncpg, "create_pool", AsyncMock(return_value="pool")) as mk,
    ):
        await database.get_db_pool()
        assert mk.call_args.kwargs["dsn"] == settings.DATABASE_URL
    database._db_pool = None
