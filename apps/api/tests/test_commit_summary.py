"""Unit tests for the AI Commit Summary Generator (Task 62)."""

import json
import uuid
from unittest.mock import AsyncMock

import httpx
import pydantic
import pytest

from app.activities.commit_summary import generate_commit_summary_activity
from app.schemas.commit_summary import (
    CommitChangeType,
    CommitRiskLevel,
    CommitSummaryResult,
)
from app.services.commit_summary import (
    build_commit_summary_prompts,
    call_litellm_commit_summary,
    create_safe_fallback_commit_summary,
    generate_commit_summary,
)

REPO_ID = str(uuid.uuid4())
ORG_ID = str(uuid.uuid4())
COMMIT_SHA = "abc123def4567890abcdef1234567890abcdef12"


# =============================================================================
# 1. Pydantic Schema Tests
# =============================================================================


def test_commit_summary_result_schema_valid():
    """Verifies that CommitSummaryResult validates all schema fields."""
    result = CommitSummaryResult.model_validate(
        {
            "what_changed": "Adds JWT refresh handling to the auth middleware.",
            "why": "Access tokens expired mid-session causing 401s.",
            "impact": "Sessions now renew transparently; no client changes needed.",
            "change_type": "bugfix",
            "risk_level": "medium",
            "affected_areas": ["auth", "api/middleware"],
        }
    )
    assert result.what_changed.startswith("Adds JWT")
    assert result.why and result.impact
    assert result.change_type == CommitChangeType.BUGFIX
    assert result.risk_level == CommitRiskLevel.MEDIUM
    assert result.affected_areas == ["auth", "api/middleware"]


def test_commit_summary_result_schema_invalid_enum():
    """Verifies that invalid enum values raise ValidationError."""
    with pytest.raises(pydantic.ValidationError):
        CommitSummaryResult.model_validate(
            {"what_changed": "t", "why": "w", "impact": "i", "change_type": "nonsense"}
        )


def test_commit_summary_result_defaults():
    """Verifies defaults for optional fields."""
    result = CommitSummaryResult(what_changed="w", why="y", impact="i")
    assert result.change_type == CommitChangeType.OTHER
    assert result.risk_level == CommitRiskLevel.LOW
    assert result.affected_areas == []


# =============================================================================
# 2. Fallback & Prompt Tests
# =============================================================================


def test_create_safe_fallback_uses_first_line_of_message():
    fallback = create_safe_fallback_commit_summary(
        commit_message="Fix race condition in SSE relay\n\nLong body...",
        error_reason=None,
    )
    assert fallback.what_changed == "Fix race condition in SSE relay"
    assert fallback.change_type == CommitChangeType.OTHER


def test_create_safe_fallback_includes_error_reason():
    fallback = create_safe_fallback_commit_summary(
        commit_message="chore: bump deps",
        error_reason="Rate limit exceeded",
    )
    assert "AI summary unavailable: Rate limit exceeded" in fallback.what_changed
    assert "Rate limit exceeded" in fallback.why


def test_build_prompts_fences_diff_and_truncates():
    system_prompt, user_prompt = build_commit_summary_prompts(
        commit_message="feat: add endpoint",
        diff="x" * 100,
    )
    assert "<CommitDiff>" in user_prompt
    assert "<CommitMessage>" in user_prompt
    assert "ONLY" in system_prompt

    _, truncated_user = build_commit_summary_prompts(
        commit_message="m",
        diff="y" * (20_000),
    )
    # MAX_DIFF_CHARS = 16_000 plus wrapper text stays well under 20k
    assert len(truncated_user) < 20_000


# =============================================================================
# 3. LiteLLM Structured Output & Resilience Tests
# =============================================================================


def _mock_success_response(result: dict) -> AsyncMock:
    mock_client = AsyncMock()
    mock_post_res = AsyncMock()
    mock_post_res.status_code = 200
    mock_post_res.json.return_value = {"choices": [{"message": {"content": json.dumps(result)}}]}
    mock_client.post.return_value = mock_post_res
    return mock_client


@pytest.mark.asyncio
async def test_call_litellm_commit_summary_success():
    mock_client = _mock_success_response(
        {
            "what_changed": "Refactors the embedder retry loop into one shared helper.",
            "why": "Deduplicates retry logic across embedder call sites.",
            "impact": "No behavior change; fewer duplicate paths to maintain.",
            "change_type": "refactor",
            "risk_level": "low",
            "affected_areas": ["apps/api/app/ingestion"],
        }
    )

    result = await call_litellm_commit_summary(
        system_prompt="System instructions",
        user_prompt="Summarize this diff",
        repo_id=REPO_ID,
        org_id=ORG_ID,
        commit_sha=COMMIT_SHA,
        client=mock_client,
        fallback_message="refactor: dedupe retries",
    )

    assert result.change_type == CommitChangeType.REFACTOR
    assert result.risk_level == CommitRiskLevel.LOW
    assert "embedder" in result.what_changed

    payload = mock_client.post.call_args.kwargs["json"]
    assert payload["response_format"]["json_schema"]["strict"] is True
    assert payload["metadata"]["commit_sha"] == COMMIT_SHA[:12]


@pytest.mark.asyncio
async def test_call_litellm_commit_summary_fallback_on_http_error():
    mock_client = AsyncMock()
    mock_res = AsyncMock()
    mock_res.status_code = 503
    mock_res.text = "upstream unavailable"
    mock_client.post.return_value = mock_res

    result = await call_litellm_commit_summary(
        system_prompt="s",
        user_prompt="u",
        repo_id=REPO_ID,
        org_id=ORG_ID,
        client=mock_client,
        max_retries=1,
        initial_backoff=0.01,
        max_backoff=0.02,
        fallback_message="fix: the thing",
    )

    assert result.what_changed.startswith("fix: the thing")
    assert "Server error 503" in result.what_changed


@pytest.mark.asyncio
async def test_call_litellm_commit_summary_fallback_on_invalid_json():
    mock_client = AsyncMock()
    mock_res = AsyncMock()
    mock_res.status_code = 200
    mock_res.json.return_value = {"choices": [{"message": {"content": "not-json-at-all"}}]}
    mock_client.post.return_value = mock_res

    result = await call_litellm_commit_summary(
        system_prompt="s",
        user_prompt="u",
        repo_id=REPO_ID,
        org_id=ORG_ID,
        client=mock_client,
        max_retries=0,
        fallback_message="docs: readme",
    )

    assert result.what_changed.startswith("docs: readme")


@pytest.mark.asyncio
async def test_generate_commit_summary_end_to_end_with_mock_client():
    mock_client = _mock_success_response(
        {
            "what_changed": "Adds a per-repo toggle for AI PR review.",
            "why": "Teams want to opt out of automated reviews per repository.",
            "impact": "Webhook handler skips enqueueing when the toggle is off.",
            "change_type": "feature",
            "risk_level": "medium",
            "affected_areas": ["webhooks", "db/schema"],
        }
    )

    result = await generate_commit_summary(
        repo_id=REPO_ID,
        org_id=ORG_ID,
        commit_sha=COMMIT_SHA,
        commit_message="feat(web): PR review toggle",
        diff="+ai_pr_review_enabled boolean",
        client=mock_client,
    )

    assert isinstance(result, CommitSummaryResult)
    assert result.change_type == CommitChangeType.FEATURE
    assert "toggle" in result.what_changed


# =============================================================================
# 4. Activity Tests
# =============================================================================


@pytest.mark.asyncio
async def test_generate_commit_summary_activity_success(monkeypatch):
    expected = CommitSummaryResult(
        what_changed="Patches XSS vector in markdown renderer.",
        why="Unsanitized HTML reached the DOM via user markdown.",
        impact="Rendered markdown is now escaped; closes the reported XSS vector.",
        change_type=CommitChangeType.BUGFIX,
        risk_level=CommitRiskLevel.HIGH,
        affected_areas=["ui/markdown"],
    )

    async def fake_generate(**kwargs):
        return expected

    monkeypatch.setattr("app.activities.commit_summary.generate_commit_summary", fake_generate)

    output = await generate_commit_summary_activity(
        repo_id=REPO_ID,
        org_id=ORG_ID,
        commit_sha=COMMIT_SHA,
        commit_message="fix: XSS in markdown",
        diff="-innerHTML = html\n+sanitize(html)",
    )

    assert output["status"] == "success"
    assert output["summary_result"]["risk_level"] == "high"
    assert output["error"] is None


@pytest.mark.asyncio
async def test_generate_commit_summary_activity_fallback_is_never_raised(monkeypatch):
    async def boom(**kwargs):
        raise RuntimeError("LLM exploded")

    monkeypatch.setattr("app.activities.commit_summary.generate_commit_summary", boom)

    output = await generate_commit_summary_activity(
        repo_id=REPO_ID,
        org_id=ORG_ID,
        commit_sha=COMMIT_SHA,
        commit_message="fix: login flow",
        diff="+await login()",
    )

    assert output["status"] == "fallback_error"
    assert output["summary_result"]["what_changed"].startswith("fix: login flow")
    assert "LLM exploded" in output["error"]


def test_httpx_import_surface_unchanged():
    """Guards against accidental direct-provider imports bypassing the proxy."""
    import app.services.commit_summary as svc

    source = open(svc.__file__).read()
    assert "api.openai.com" not in source
    assert "api.anthropic.com" not in source
    assert httpx is not None
