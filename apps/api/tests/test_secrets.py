import httpx
import pytest

from app.core.config import settings
from app.core.secrets import SecretsManager
from app.main import app


def test_secrets_masking():
    """Test that secrets masking utility prevents accidental exposure."""
    assert SecretsManager.mask_secret(None) == "[EMPTY]"
    assert SecretsManager.mask_secret("") == "[EMPTY]"
    assert SecretsManager.mask_secret("12345") == "********"
    assert SecretsManager.mask_secret("12345678") == "********"

    masked = SecretsManager.mask_secret("sk-ant-api03-abcdef123456")
    assert masked.startswith("sk-ant")
    assert masked.endswith("3456")
    assert "abcdef" not in masked


def test_settings_defaults():
    """Test that core configuration settings load proper defaults."""
    assert settings.ENVIRONMENT in ("development", "staging", "production")
    assert settings.VAULT_ADDR.startswith("http")
    assert settings.DATABASE_URL.startswith("postgresql://")
    assert settings.REDIS_URL.startswith("redis://")


@pytest.mark.asyncio
async def test_secrets_manager_fallback():
    """Test that SecretsManager gracefully falls back to settings when Vault is offline."""
    # Point to a non-existent port to simulate offline Vault
    mgr = SecretsManager(
        vault_addr="http://127.0.0.1:59999",
        vault_token="dummy",
        default_path="devorbyx/dev",
    )

    db_secret = await mgr.get_secret("DATABASE_URL")
    assert db_secret == settings.DATABASE_URL


@pytest.mark.asyncio
async def test_secrets_manager_caching():
    """Test in-memory cache behavior and cache invalidation."""
    mgr = SecretsManager(cache_ttl_seconds=10)
    mgr._cache["kv:devorbyx/test"] = {
        "data": {"API_KEY": "cached_secret_value"},
        "expires_at": 9999999999,
    }

    res = await mgr.get_secret_dict("devorbyx/test")
    assert res == {"API_KEY": "cached_secret_value"}

    mgr.clear_cache()
    assert len(mgr._cache) == 0


@pytest.mark.asyncio
async def test_health_secrets_endpoint():
    """Test the /health/secrets FastAPI endpoint."""
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.get("/health/secrets")
        assert response.status_code == 200
        data = response.json()
        assert "status" in data
        assert "environment" in data
        assert "vault" in data
        assert "resolved_secrets" in data
        assert "DATABASE_URL" in data["resolved_secrets"]
        assert "AUTH_SECRET" in data["resolved_secrets"]
