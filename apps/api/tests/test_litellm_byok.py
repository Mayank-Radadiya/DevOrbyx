"""Unit tests for BYOK resolution in core/litellm (Task 112-114)."""

from unittest.mock import patch

import pytest

from app.core.litellm import (
    byok_request_fields,
    provider_from_model,
    resolve_byok_api_key,
)


def test_provider_from_model():
    assert provider_from_model("anthropic/claude-3-5-sonnet") == "anthropic"
    assert provider_from_model("openai/gpt-4o") == "openai"
    assert provider_from_model("gpt-4o") == "openai"
    assert provider_from_model("text-embedding-3-small") == "openai"
    assert provider_from_model("unknown-model") is None


@pytest.mark.asyncio
async def test_resolve_byok_prefers_override():
    key = await resolve_byok_api_key("org-1", "openai/gpt-4o", "explicit-key")
    assert key == "explicit-key"


@pytest.mark.asyncio
async def test_resolve_byok_no_org_falls_back():
    key = await resolve_byok_api_key(None, "openai/gpt-4o", None)
    assert key is None


@pytest.mark.asyncio
async def test_resolve_byok_reads_vault_key():
    with patch(
        "app.core.litellm.secrets_manager.get_byok_key",
        return_value={"api_key": "sk-byok"},
    ) as mock:
        key = await resolve_byok_api_key("org-1", "anthropic/claude-3-5-sonnet", None)
        assert key == "sk-byok"
        mock.assert_called_once_with("org-1", "anthropic")


@pytest.mark.asyncio
async def test_resolve_byok_unconfigured_returns_none():
    with patch("app.core.litellm.secrets_manager.get_byok_key", return_value={}):
        key = await resolve_byok_api_key("org-1", "openai/gpt-4o", None)
        assert key is None


@pytest.mark.asyncio
async def test_byok_request_fields_uses_body_when_byok_present():
    with patch(
        "app.core.litellm.secrets_manager.get_byok_key",
        return_value={"api_key": "sk-byok"},
    ):
        bearer, extra, source = await byok_request_fields("org-1", "gpt-4o", None)
    if bearer is not None:
        assert isinstance(bearer, str)
    assert extra == {"api_key": "sk-byok"}
    assert source == "byok"


@pytest.mark.asyncio
async def test_byok_request_fields_platform_default_when_no_key():
    with patch("app.core.litellm.secrets_manager.get_byok_key", return_value={}):
        _bearer, extra, source = await byok_request_fields("org-1", "gpt-4o", None)
    assert extra == {}
    assert source == "platform_default"


@pytest.mark.asyncio
async def test_byok_request_fields_override_wins():
    _bearer, extra, source = await byok_request_fields("org-1", "gpt-4o", "explicit")
    assert extra == {"api_key": "explicit"}
    assert source == "byok"
