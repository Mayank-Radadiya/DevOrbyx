"""Unit tests for BYOK billing bypass (Task 163).

Path B (BYOK key present) routes directly to the provider API, bypassing
the LiteLLM proxy. Path A (no key) keeps proxy + virtual-key metering.
"""

from unittest.mock import patch

import pytest

from app.activities.byok_activities import (
    fetch_byok_credentials,
    fetch_byok_credentials_activity,
    resolve_execution_byok,
)
from app.services.agent_loop import ByokProviderError, _default_llm


class FakeResp:
    def __init__(self, status_code=200, body=None, text=""):
        self.status_code = status_code
        self._body = body or {}
        self.text = text
        self.headers = {}

    def json(self):
        return self._body

    def raise_for_status(self):
        if self.status_code >= 400:
            import httpx

            raise httpx.HTTPStatusError("err", request=None, response=None)  # type: ignore[arg-type]


class FakeClient:
    """Captures (url, headers, json) of the single POST; replays FakeResp."""

    instances: list["FakeClient"] = []

    def __init__(self, resp, *args, **kwargs):
        self.resp = resp
        self.calls: list[dict] = []
        FakeClient.instances.append(self)

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def post(self, url, headers=None, json=None):
        self.calls.append({"url": url, "headers": headers, "json": json})
        return self.resp


@pytest.fixture(autouse=True)
def _clean_clients():
    FakeClient.instances.clear()
    yield
    FakeClient.instances.clear()


def _openai_ok():
    return FakeResp(200, {"choices": [{"message": {"content": '{"done": true}'}}]}, text="ok")


MSGS = [{"role": "user", "content": "hi"}]


@pytest.mark.asyncio
async def test_bypass_routing_uses_direct_openai():
    with (
        patch(
            "app.services.agent_loop.resolve_execution_byok",
            return_value=("openai", "sk-mock-key"),
        ),
        patch(
            "app.services.agent_loop.httpx.AsyncClient",
            lambda *a, **k: FakeClient(_openai_ok()),
        ),
    ):
        out = await _default_llm(MSGS, model_name="openai/gpt-4o", metadata={"org_id": "org-1"})
    assert out == '{"done": true}'
    call = FakeClient.instances[-1].calls[0]
    assert "api.openai.com" in call["url"]
    assert "localhost:4000" not in call["url"]
    assert call["headers"]["Authorization"] == "Bearer sk-mock-key"
    # LiteLLM-style model prefix stripped for the provider API.
    assert call["json"]["model"] == "gpt-4o"


@pytest.mark.asyncio
async def test_no_key_falls_back_to_proxy_with_virtual_key():
    with (
        patch(
            "app.services.agent_loop.resolve_execution_byok",
            return_value=("openai", None),
        ),
        patch(
            "app.services.agent_loop.byok_request_fields",
            return_value=("vk-org-123", {}, "org_virtual_key"),
        ),
        patch(
            "app.services.agent_loop.httpx.AsyncClient",
            lambda *a, **k: FakeClient(_openai_ok()),
        ),
    ):
        await _default_llm(MSGS, model_name="openai/gpt-4o", metadata={"org_id": "org-1"})
    call = FakeClient.instances[-1].calls[0]
    assert "localhost:4000" in call["url"]
    assert "api.openai.com" not in call["url"]
    assert call["headers"]["Authorization"] == "Bearer vk-org-123"


@pytest.mark.asyncio
async def test_provider_mismatch_falls_back_to_platform_billing():
    """OpenAI key configured but model needs Anthropic → Path A, no failure."""

    async def _fetch(org_id, provider):
        return "sk-openai-only" if provider == "openai" else None

    with patch("app.activities.byok_activities.fetch_byok_credentials", _fetch):
        provider, key = await resolve_execution_byok("org-1", "anthropic/claude-3-5-sonnet")
        assert key is None
        provider, key = await resolve_execution_byok("org-1", "openai/gpt-4o")
        assert key == "sk-openai-only"


@pytest.mark.asyncio
async def test_invalid_byok_key_raises_clean_error_without_key_leak():
    resp = FakeResp(401, {}, text="Incorrect API key provided")
    with (
        patch(
            "app.services.agent_loop.resolve_execution_byok",
            return_value=("openai", "sk-revoked"),
        ),
        patch("app.services.agent_loop.httpx.AsyncClient", lambda *a, **k: FakeClient(resp)),
    ):
        with pytest.raises(ByokProviderError) as exc_info:
            await _default_llm(MSGS, model_name="openai/gpt-4o", metadata={"org_id": "org-1"})
    assert "BYOK Provider Error" in str(exc_info.value)
    assert "sk-revoked" not in str(exc_info.value)


@pytest.mark.asyncio
async def test_quota_exhausted_byok_key_raises_clean_error():
    resp = FakeResp(429, {}, text="insufficient_quota: you exceeded your current quota")
    with (
        patch(
            "app.services.agent_loop.resolve_execution_byok",
            return_value=("anthropic", "sk-no-credit"),
        ),
        patch("app.services.agent_loop.httpx.AsyncClient", lambda *a, **k: FakeClient(resp)),
    ):
        with pytest.raises(ByokProviderError) as exc_info:
            await _default_llm(
                MSGS, model_name="anthropic/claude-3-5-sonnet", metadata={"org_id": "org-1"}
            )
    assert "BYOK Provider Error" in str(exc_info.value)


class _FakeConn:
    def __init__(self, row):
        self.row = row

    async def fetchrow(self, *args, **kwargs):
        return self.row


class _FakePoolCtx:
    def __init__(self, row):
        self.conn = _FakeConn(row)

    async def __aenter__(self):
        return self.conn

    async def __aexit__(self, *args):
        return False


class _FakePool:
    def __init__(self, row):
        self.row = row

    def acquire(self):
        return _FakePoolCtx(self.row)


@pytest.mark.asyncio
async def test_fetch_credentials_returns_key_for_active_row():
    pool = _FakePool({"vault_secret_path": "devorbyx/byok/org-1/openai"})
    with (
        patch("app.activities.byok_activities.get_db_pool", return_value=pool),
        patch(
            "app.activities.byok_activities.secrets_manager.get_secret_dict",
            return_value={"api_key": "sk-live"},
        ),
    ):
        assert (
            await fetch_byok_credentials("12345678-1234-1234-1234-123456789012", "openai")
            == "sk-live"
        )


@pytest.mark.asyncio
async def test_fetch_credentials_none_when_no_active_row():
    with patch("app.activities.byok_activities.get_db_pool", return_value=_FakePool(None)):
        assert await fetch_byok_credentials("org-1", "openai") is None


@pytest.mark.asyncio
async def test_routing_activity_never_returns_key_material():
    with patch("app.activities.byok_activities.fetch_byok_credentials", return_value="sk-live"):
        decision = await fetch_byok_credentials_activity("org-1", "openai")
    assert decision == {
        "provider": "openai",
        "configured": True,
        "key_source": "byok",
    }
    assert "sk-live" not in str(decision.values())
