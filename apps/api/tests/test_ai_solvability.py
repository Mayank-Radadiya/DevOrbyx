"""Tests for Tasks 163-164: enum validation + debounce, LiteLLM routing."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import UUID

import httpx
import pytest

from app.core.config import settings
from app.main import app
from app.services import ai_solvability
from app.services.ai_solvability import (
    SolvabilityResult,
    content_hash,
    should_rescore,
)


def test_raw_score_not_trusted():
    assert SolvabilityResult.model_validate({"score": "ultra"}).score == "medium"
    assert SolvabilityResult.model_validate({"score": "high"}).score == "high"


def test_five_rapid_edits_do_not_rescore():
    now = datetime.now(UTC)
    base = {
        "score": "high",
        "content_hash": content_hash("t", "b"),
        "scored_at": (now - timedelta(minutes=1)).isoformat(),
    }
    # same content 5x in a minute: all skip
    for _ in range(5):
        assert should_rescore(base, content_hash("t", "b"), now) is False
    # changed content but within 5min window: still skip
    assert should_rescore(base, "differenthash1234", now) is False
    # changed content after window: rescore
    old = {**base, "scored_at": (now - timedelta(minutes=10)).isoformat()}
    assert should_rescore(old, "differenthash1234", now) is True


def test_bulk_skips_scored_unchanged():
    now = datetime.now(UTC)
    scored = {
        "score": "low",
        "content_hash": content_hash("a", "b"),
        "scored_at": now.isoformat(),
    }
    assert should_rescore(scored, content_hash("a", "b"), now) is False
    assert should_rescore(None, content_hash("a", "b"), now) is True


@pytest.mark.asyncio
async def test_litellm_routing_and_enum_guard(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        ai_solvability, "byok_request_fields", AsyncMock(return_value=(None, {}, "test"))
    )
    calls = {}

    class FakeResp:
        status_code = 200

        def json(self):
            return {"choices": [{"message": {"content": '{"score": "hacked", "reasoning": "x"}'}}]}

    class FakeClient:
        async def post(self, url, json=None, headers=None):
            calls["url"] = url
            calls["metadata"] = (json or {}).get("metadata")
            return FakeResp()

        async def aclose(self):
            pass

    res = await ai_solvability.score_issue_solvability(
        "repo", "org", "title", "body", client=FakeClient()
    )
    assert "/chat/completions" in calls["url"]  # LiteLLM proxy, same invariant
    assert calls["metadata"]["org_id"] == "org"
    assert res.score == "medium"  # raw "hacked" rejected to enum default


@pytest.fixture
def scoring_request() -> dict[str, str]:
    return {
        "repo_id": "c1111111-1111-1111-1111-111111111111",
        "org_id": "b1111111-1111-1111-1111-111111111111",
        "title": "Fix login",
        "body": "Steps 🐛",
    }


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("configured", "supplied", "status_code"),
    [("", None, 401), ("  ", "anything", 403), ("correct", "wrong", 403)],
)
async def test_internal_scoring_rejects_unauthorized_requests(
    monkeypatch: pytest.MonkeyPatch,
    scoring_request: dict[str, str],
    configured: str,
    supplied: str | None,
    status_code: int,
) -> None:
    scorer = AsyncMock()
    monkeypatch.setattr(settings, "INTERNAL_API_SECRET", configured)
    monkeypatch.setattr(ai_solvability, "score_issue_solvability", scorer)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.post(
            "/api/internal/issues/solvability",
            json=scoring_request,
            headers={"X-Internal-Secret": supplied} if supplied else {},
        )

    assert response.status_code == status_code
    scorer.assert_not_awaited()


@pytest.mark.asyncio
async def test_internal_scoring_returns_valid_score_and_content_hash(
    monkeypatch: pytest.MonkeyPatch,
    internal_auth_header: dict[str, str],
    scoring_request: dict[str, str],
) -> None:
    score = SolvabilityResult(
        score="high",
        reasoning="Reproduction provided",
        content_hash=content_hash(scoring_request["title"], scoring_request["body"]),
        scored_at="2026-01-01T00:00:00+00:00",
    )
    from app.routers import solvability

    fetchval = AsyncMock(return_value=True)
    monkeypatch.setattr(
        solvability,
        "get_db_pool",
        AsyncMock(return_value=SimpleNamespace(fetchval=fetchval)),
    )
    scorer = AsyncMock(return_value=score)
    monkeypatch.setattr(ai_solvability, "score_issue_solvability", scorer)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.post(
            "/api/internal/issues/solvability",
            headers=internal_auth_header,
            json=scoring_request,
        )

    assert response.status_code == 200
    assert response.json() == score.model_dump()
    scorer.assert_awaited_once_with(**scoring_request)
    assert fetchval.await_count == 1
    assert fetchval.await_args.args[1:] == (
        UUID(scoring_request["repo_id"]),
        UUID(scoring_request["org_id"]),
    )


@pytest.mark.asyncio
async def test_internal_scoring_checks_repository_ownership(
    monkeypatch: pytest.MonkeyPatch,
    internal_auth_header: dict[str, str],
    scoring_request: dict[str, str],
) -> None:
    from app.routers import solvability

    scorer = AsyncMock(return_value=SolvabilityResult(score="high"))
    monkeypatch.setattr(ai_solvability, "score_issue_solvability", scorer)
    monkeypatch.setattr(
        solvability,
        "get_db_pool",
        AsyncMock(return_value=SimpleNamespace(fetchval=AsyncMock(return_value=None))),
    )
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.post(
            "/api/internal/issues/solvability",
            headers=internal_auth_header,
            json=scoring_request,
        )

    assert response.status_code == 404
    scorer.assert_not_awaited()
