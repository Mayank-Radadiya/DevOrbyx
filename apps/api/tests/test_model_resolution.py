"""Task 117 — model resolution chain: explicit > repo config > RUN_PLAN_MODEL."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.core.litellm import _MODEL_CACHE_TTL, get_repo_default_model, resolve_run_model

REPO = "d14661e7-dc12-4cb4-bb65-46b96677ac4c"
ORG = "92c2fb17-89e3-44a2-a3be-064067679e00"


@pytest.fixture(autouse=True)
def _clear_model_cache():
    from app.core.litellm import _MODEL_CACHE

    _MODEL_CACHE.clear()
    yield
    _MODEL_CACHE.clear()


class _FakeConn:
    def __init__(self, row):
        self.row = row
        self.fetchrow = AsyncMock(return_value=row)

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False


class _FakePool:
    def __init__(self, row):
        self.conn = _FakeConn(row)
        # Code does `async with pool.acquire() as conn` — sync call, CM result.
        self.acquire = MagicMock(return_value=self.conn)


def _pool_with_row(row):
    return _FakePool(row)


@pytest.mark.asyncio
async def test_explicit_wins_over_config():
    with (
        patch("app.core.litellm.get_db_pool", new=AsyncMock()),
        patch("app.core.litellm.settings") as mock_settings,
    ):
        mock_settings.RUN_PLAN_MODEL = "gpt-4o-mini"
        resolved = await resolve_run_model(ORG, REPO, explicit="claude-3-5-sonnet-20240620")
    assert resolved == "claude-3-5-sonnet-20240620"


@pytest.mark.asyncio
async def test_repo_config_beats_default():
    pool = _pool_with_row({"model_name": "claude-3-5-sonnet-20240620"})
    with (
        patch("app.core.litellm.get_db_pool", new=AsyncMock(return_value=pool)),
        patch("app.core.litellm.settings") as mock_settings,
    ):
        mock_settings.RUN_PLAN_MODEL = "gpt-4o-mini"
        resolved = await resolve_run_model(ORG, REPO)
    assert resolved == "claude-3-5-sonnet-20240620"


@pytest.mark.asyncio
async def test_falls_back_to_run_plan_model():
    pool = _pool_with_row(None)
    with (
        patch("app.core.litellm.get_db_pool", new=AsyncMock(return_value=pool)),
        patch("app.core.litellm.settings") as mock_settings,
    ):
        mock_settings.RUN_PLAN_MODEL = "gemini-flash-latest"
        resolved = await resolve_run_model(ORG, REPO)
    assert resolved == "gemini-flash-latest"


@pytest.mark.asyncio
async def test_cache_prevents_second_query():
    pool = _pool_with_row({"model_name": "cached-model"})
    with (
        patch("app.core.litellm.get_db_pool", new=AsyncMock(return_value=pool)),
        patch.dict("app.core.litellm._MODEL_CACHE", {}, clear=True),
    ):
        first = await get_repo_default_model(REPO)
        second = await get_repo_default_model(REPO)
    assert first == second == "cached-model"
    assert pool.acquire.call_count == 1  # second hit served from cache
    assert _MODEL_CACHE_TTL == 60.0


@pytest.mark.asyncio
async def test_no_repo_id_short_circuits():
    assert await get_repo_default_model(None) is None
