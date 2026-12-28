"""Unit tests for Temporal worker production configuration validation (Task 185).

Verifies fail-fast boot guard:
- Rejection of sk_test_ Stripe keys in production.
- Rejection of bypass flags (MOCK_LLM_RESPONSES, NEXT_PUBLIC_BYPASS_AUTH, RUN_AGENT_LLM_STUB).
- Rejection of localhost infrastructure URLs (Postgres, Redis, Temporal).
- Rejection of development secret placeholders.
- Acceptance of valid live production configuration.
"""

import pytest
from pydantic import ValidationError

from apps.workers.temporal.config import TemporalWorkerSettings

CLEAN_PROD_ENV = {
    "ENVIRONMENT": "production",
    "NODE_ENV": "production",
    "DATABASE_URL": "postgresql://admin:SecretPass123!@db.prd.devorbit.internal:5432/devorbyx_prd",
    "REDIS_URL": "rediss://default:SecretPass123!@redis.prd.devorbit.internal:6379",
    "TEMPORAL_ADDRESS": "devorbit-prod.tmprl.cloud:7233",
    "AUTH_SECRET": "a1b2c3d4e5f60718293a4b5c6d7e8f901a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d",
    "JWT_SECRET": "b2c3d4e5f60718293a4b5c6d7e8f901a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e",
    "ENCRYPTION_KEY": "c3d4e5f60718293a4b5c6d7e8f901a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f",
    "INTERNAL_API_SECRET": "d4e5f60718293a4b5c6d7e8f901a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f90",
    "NEXT_PUBLIC_APP_URL": "https://app.devorbit.io",
    "WEB_APP_URL": "https://app.devorbit.io",
    "STRIPE_SECRET_KEY": "sk_live_51M0MockStripeLiveSecretKeyStrictFormatForProd12345",
    "ANTHROPIC_API_KEY": "sk-ant-api03-live-platform-key-devorbit-prod-12345",
    "OPENAI_API_KEY": "sk-proj-live-platform-key-devorbit-prod-12345",
}


def test_production_guard_rejects_stripe_test_key():
    """Worker fails to boot when Stripe test key is used in production."""
    bad_env = {
        **CLEAN_PROD_ENV,
        "STRIPE_SECRET_KEY": "sk_test_51MockStripeSecretKeyForTestingOnly",
    }
    with pytest.raises(ValidationError) as exc_info:
        TemporalWorkerSettings(**bad_env)
    assert "sk_live_" in str(exc_info.value)
    assert "sk_test_" in str(exc_info.value)


def test_production_guard_rejects_bypass_flags():
    """Worker rejects MOCK_LLM_RESPONSES and NEXT_PUBLIC_BYPASS_AUTH in production."""
    with pytest.raises(ValidationError) as exc_info:
        TemporalWorkerSettings(**{**CLEAN_PROD_ENV, "MOCK_LLM_RESPONSES": "true"})
    assert "MOCK_LLM_RESPONSES" in str(exc_info.value)

    with pytest.raises(ValidationError) as exc_info:
        TemporalWorkerSettings(**{**CLEAN_PROD_ENV, "NEXT_PUBLIC_BYPASS_AUTH": "true"})
    assert "NEXT_PUBLIC_BYPASS_AUTH" in str(exc_info.value)


def test_production_guard_rejects_localhost_infrastructure():
    """Worker fails boot if Temporal, Postgres, or Redis points to localhost."""
    with pytest.raises(ValidationError) as exc_info:
        TemporalWorkerSettings(
            **{**CLEAN_PROD_ENV, "TEMPORAL_ADDRESS": "localhost:7233"}
        )
    assert "TEMPORAL_ADDRESS" in str(exc_info.value)

    with pytest.raises(ValidationError) as exc_info:
        TemporalWorkerSettings(
            **{
                **CLEAN_PROD_ENV,
                "DATABASE_URL": "postgresql://devorbyx:devorbyx@localhost:5432/devorbyx",
            }
        )
    assert "DATABASE_URL" in str(exc_info.value)

    with pytest.raises(ValidationError) as exc_info:
        TemporalWorkerSettings(
            **{**CLEAN_PROD_ENV, "REDIS_URL": "redis://127.0.0.1:6379"}
        )
    assert "REDIS_URL" in str(exc_info.value)


def test_production_guard_rejects_mock_llm_keys():
    """Worker rejects mock LLM keys in production."""
    with pytest.raises(ValidationError) as exc_info:
        TemporalWorkerSettings(
            **{**CLEAN_PROD_ENV, "ANTHROPIC_API_KEY": "mock_anthropic_key_123"}
        )
    assert "ANTHROPIC_API_KEY" in str(exc_info.value)


def test_clean_production_settings_succeed():
    """Worker accepts clean production configuration."""
    cfg = TemporalWorkerSettings(**CLEAN_PROD_ENV)
    assert cfg.ENVIRONMENT == "production"
    assert cfg.STRIPE_SECRET_KEY == CLEAN_PROD_ENV["STRIPE_SECRET_KEY"]
    assert cfg.TEMPORAL_ADDRESS == CLEAN_PROD_ENV["TEMPORAL_ADDRESS"]


@pytest.mark.parametrize("secret", [None, "", "   "])
def test_production_worker_requires_internal_secret(
    monkeypatch: pytest.MonkeyPatch, secret: str | None
) -> None:
    """A worker cannot boot in production with an absent or blank credential."""
    monkeypatch.delenv("INTERNAL_API_SECRET", raising=False)
    config = {
        key: value
        for key, value in CLEAN_PROD_ENV.items()
        if key != "INTERNAL_API_SECRET"
    }
    if secret is not None:
        config["INTERNAL_API_SECRET"] = secret

    with pytest.raises(ValidationError, match="INTERNAL_API_SECRET is not configured"):
        TemporalWorkerSettings(_env_file=None, **config)


def test_development_worker_has_no_implicit_internal_secret(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Development may load config without generating an internal credential."""
    monkeypatch.delenv("INTERNAL_API_SECRET", raising=False)
    assert not TemporalWorkerSettings(_env_file=None).INTERNAL_API_SECRET


@pytest.mark.parametrize(
    "name", ["AUTH_SECRET", "JWT_SECRET", "ENCRYPTION_KEY", "VAULT_TOKEN"]
)
def test_development_config_never_supplies_known_secrets(
    monkeypatch: pytest.MonkeyPatch, name: str
) -> None:
    monkeypatch.delenv(name, raising=False)
    assert not getattr(TemporalWorkerSettings(_env_file=None), name)
