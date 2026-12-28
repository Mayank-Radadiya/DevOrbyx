"""Configuration and environment variable validation for Temporal Workers (Task 185).

Enforces strict fail-fast validation in production mode:
- Stripe keys must start with sk_live_ (sk_test_ strictly forbidden).
- Development bypasses (MOCK_LLM_RESPONSES, NEXT_PUBLIC_BYPASS_AUTH, RUN_AGENT_LLM_STUB) rejected.
- Infrastructure URLs (Postgres, Redis, Temporal) cannot point to localhost.
- Secrets cannot use development default placeholders.
- LLM keys cannot use mock prefixes.
"""

from __future__ import annotations

import logging
import os
import sys
from typing import Any, Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

logger = logging.getLogger("devorbyx.workers.temporal.config")


def _is_truthy(val: Any) -> bool:
    if isinstance(val, bool):
        return val
    if isinstance(val, str):
        return val.strip().lower() in ("true", "1", "yes", "on")
    return False


class TemporalWorkerSettings(BaseSettings):
    """Pydantic Settings for the Temporal Worker runtime."""

    model_config = SettingsConfigDict(
        env_file=(".env", ".env.local"),
        env_file_encoding="utf-8",
        hide_input_in_errors=True,
        extra="ignore",
    )

    # Core Environment
    ENVIRONMENT: Literal["development", "staging", "production"] = "development"
    NODE_ENV: str | None = None
    DEBUG: bool = False

    # URLs
    WEB_APP_URL: str = "http://localhost:3000"
    NEXT_PUBLIC_APP_URL: str = "http://localhost:3000"

    # Infrastructure Services
    DATABASE_URL: str = "postgresql://devorbyx:devorbyx@localhost:5432/devorbyx"
    DATABASE_POOLED_URL: str | None = None
    REDIS_URL: str = "redis://localhost:6379"
    TEMPORAL_ADDRESS: str = "localhost:7233"
    TEMPORAL_NAMESPACE: str = "default"
    TEMPORAL_TASK_QUEUE: str = "devorbyx-ingestion-queue"
    TEMPORAL_CLOUD_API_KEY: str | None = None

    # Cryptographic Secrets
    AUTH_SECRET: str = ""
    JWT_SECRET: str = ""
    ENCRYPTION_KEY: str = ""
    INTERNAL_API_SECRET: str = ""

    # Secrets Management
    VAULT_ADDR: str = "http://127.0.0.1:8200"
    VAULT_TOKEN: str = ""
    VAULT_PATH: str = "devorbyx/dev"
    DOPPLER_TOKEN: str | None = None

    # Billing & Third-Party APIs
    STRIPE_SECRET_KEY: str | None = None
    SLACK_SIGNING_SECRET: str | None = None

    # LLM Providers
    ANTHROPIC_API_KEY: str | None = None
    OPENAI_API_KEY: str | None = None
    GEMINI_API_KEY: str | None = None
    LITELLM_PROXY_URL: str | None = "http://localhost:4000"
    LITELLM_MASTER_KEY: str | None = None

    # Sandbox & Runner Settings
    SANDBOX_PROVIDER: str | None = None
    E2B_API_KEY: str | None = Field(default=None, repr=False)
    SANDBOX_IMAGE: str = "base"  # E2B template name or ID
    SANDBOX_TIMEOUT_SECONDS: int = 1800

    # Development Bypasses & Test Hooks (Must NEVER be active in production)
    MOCK_LLM_RESPONSES: Any = None
    NEXT_PUBLIC_BYPASS_AUTH: Any = None
    RUN_AGENT_LLM_STUB: str = ""
    RUN_SIMULATE_BUDGET_EXCEEDED: str = ""

    # Optional Sentry / Monitoring
    SENTRY_DSN: str | None = None
    SENTRY_ENVIRONMENT: str | None = None

    # BigQuery Data Warehousing (Task 189)
    BIGQUERY_PROJECT_ID: str | None = None
    BIGQUERY_DATASET_ID: str = "devorbyx_analytics"
    BIGQUERY_LOCATION: str = "US"
    BIGQUERY_CREDENTIALS_JSON: str | None = None
    BIGQUERY_CREDENTIALS_PATH: str | None = None

    @model_validator(mode="after")
    def validate_production_constraints(self) -> TemporalWorkerSettings:
        is_prod = (
            self.ENVIRONMENT == "production"
            or (self.NODE_ENV and self.NODE_ENV.lower() == "production")
            or os.getenv("ENVIRONMENT") == "production"
            or os.getenv("NODE_ENV") == "production"
        )

        if not is_prod:
            return self

        # 1. Stripe Live Mode Enforcement
        if self.STRIPE_SECRET_KEY:
            if self.STRIPE_SECRET_KEY.startswith("sk_test_"):
                raise ValueError(
                    "Stripe key must start with sk_live_ in production (received sk_test_)"
                )
            if not self.STRIPE_SECRET_KEY.startswith("sk_live_"):
                raise ValueError(
                    "Stripe secret key must start with sk_live_ in production"
                )

        # 2. Development Bypass Flags Rejection
        if _is_truthy(self.MOCK_LLM_RESPONSES) or _is_truthy(
            os.getenv("MOCK_LLM_RESPONSES")
        ):
            raise ValueError("MOCK_LLM_RESPONSES cannot be enabled in production")

        if _is_truthy(self.NEXT_PUBLIC_BYPASS_AUTH) or _is_truthy(
            os.getenv("NEXT_PUBLIC_BYPASS_AUTH")
        ):
            raise ValueError("NEXT_PUBLIC_BYPASS_AUTH cannot be enabled in production")

        if self.RUN_AGENT_LLM_STUB or os.getenv("RUN_AGENT_LLM_STUB"):
            raise ValueError(
                "RUN_AGENT_LLM_STUB test hook cannot be enabled in production"
            )

        # 3. Infrastructure Localhost Rejection
        if "localhost" in self.DATABASE_URL or "127.0.0.1" in self.DATABASE_URL:
            raise ValueError(
                "DATABASE_URL cannot point to localhost/127.0.0.1 in production"
            )

        if "devorbyx:devorbyx@localhost:5432" in self.DATABASE_URL:
            raise ValueError(
                "DATABASE_URL cannot use default development credentials in production"
            )

        if "localhost" in self.REDIS_URL or "127.0.0.1" in self.REDIS_URL:
            raise ValueError(
                "REDIS_URL cannot point to localhost/127.0.0.1 in production"
            )

        if "localhost" in self.TEMPORAL_ADDRESS or "127.0.0.1" in self.TEMPORAL_ADDRESS:
            raise ValueError(
                "TEMPORAL_ADDRESS cannot point to localhost/127.0.0.1 in production"
            )

        for name in (
            "AUTH_SECRET",
            "JWT_SECRET",
            "ENCRYPTION_KEY",
            "INTERNAL_API_SECRET",
        ):
            if not getattr(self, name).strip():
                raise ValueError(f"{name} is not configured")

        # 4. Cryptographic Secret Placeholders
        dev_placeholders = [
            "devorbyx_dev",
            "replace_in_prod",
            "must_be_set_in_vault",
            "devorbyx_stg",
        ]
        for ph in dev_placeholders:
            if ph in self.AUTH_SECRET:
                raise ValueError(
                    "AUTH_SECRET contains development placeholder in production"
                )
            if ph in self.JWT_SECRET:
                raise ValueError(
                    "JWT_SECRET contains development placeholder in production"
                )
            if ph in self.ENCRYPTION_KEY:
                raise ValueError(
                    "ENCRYPTION_KEY contains development placeholder in production"
                )
            if ph in self.INTERNAL_API_SECRET:
                raise ValueError(
                    "INTERNAL_API_SECRET contains development placeholder in production"
                )

        # 5. LLM API Keys Mock Prefix Rejection
        if self.ANTHROPIC_API_KEY and (
            self.ANTHROPIC_API_KEY.startswith("mock_")
            or "mock" in self.ANTHROPIC_API_KEY
        ):
            raise ValueError("ANTHROPIC_API_KEY cannot be a mock key in production")

        if self.OPENAI_API_KEY and (
            self.OPENAI_API_KEY.startswith("mock_") or "mock" in self.OPENAI_API_KEY
        ):
            raise ValueError("OPENAI_API_KEY cannot be a mock key in production")

        if self.GEMINI_API_KEY and (
            self.GEMINI_API_KEY.startswith("mock_") or "mock" in self.GEMINI_API_KEY
        ):
            raise ValueError("GEMINI_API_KEY cannot be a mock key in production")

        # 6. App URL Localhost Rejection
        if (
            "localhost" in self.NEXT_PUBLIC_APP_URL
            or "127.0.0.1" in self.NEXT_PUBLIC_APP_URL
        ):
            raise ValueError(
                "NEXT_PUBLIC_APP_URL cannot point to localhost in production"
            )

        return self


def validate_worker_config() -> TemporalWorkerSettings:
    """Validates worker settings and crashes immediately if production rules fail."""
    try:
        return TemporalWorkerSettings()
    except Exception as exc:
        logger.critical(
            "FATAL: Temporal Worker configuration validation failed: %s", exc
        )
        sys.stderr.write(
            f"\n❌ FATAL: Temporal Worker configuration validation failed:\n{exc}\n\n"
        )
        sys.stderr.flush()
        raise


temporal_settings = validate_worker_config()

__all__ = ["TemporalWorkerSettings", "temporal_settings", "validate_worker_config"]
