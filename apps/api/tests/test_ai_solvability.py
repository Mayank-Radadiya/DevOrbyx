"""Tests for Tasks 163-164: enum validation + debounce, LiteLLM routing."""

from datetime import UTC, datetime, timedelta

import pytest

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
async def test_litellm_routing_and_enum_guard():
    from app.services import ai_solvability as mod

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

    res = await mod.score_issue_solvability("repo", "org", "title", "body", client=FakeClient())
    assert "/chat/completions" in calls["url"]  # LiteLLM proxy, same invariant
    assert calls["metadata"]["org_id"] == "org"
    assert res.score == "medium"  # raw "hacked" rejected to enum default
