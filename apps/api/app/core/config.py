from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application configuration and base environment settings."""

    model_config = SettingsConfigDict(
        env_file=(".env", ".env.local"),
        env_file_encoding="utf-8",
        hide_input_in_errors=True,
        extra="ignore",
    )

    # Core
    ENVIRONMENT: Literal["development", "staging", "production"] = "development"
    DEBUG: bool = False
    PORT_AGENT: int = 8000
    WEB_APP_URL: str = "http://localhost:3000"
    NEXT_PUBLIC_APP_URL: str = "http://localhost:3000"

    # Infrastructure
    DATABASE_URL: str = "postgresql://devorbyx:devorbyx@localhost:5432/devorbyx"
    # Pooled connection string (PgBouncer :6432 in compose, Supavisor/pooler URL in
    # serverless prod). Falls back to DATABASE_URL when unset. See database.py.
    DATABASE_POOLED_URL: str | None = None
    DATABASE_POOL_MIN_SIZE: int = 1
    DATABASE_POOL_MAX_SIZE: int = 10
    REDIS_URL: str = "redis://localhost:6379"
    TEMPORAL_ADDRESS: str = "localhost:7233"
    TEMPORAL_NAMESPACE: str = "default"
    TEMPORAL_TASK_QUEUE: str = "devorbyx-ingestion-queue"
    SANDBOX_PROVIDER: str | None = None
    E2B_API_KEY: str | None = Field(default=None, repr=False)
    # Test hook: JSON array of scripted agent actions (see agent_loop._default_llm)
    RUN_AGENT_LLM_STUB: str = ""
    # Test hook: raise AgentBudgetExceededError on first LLM call (Task 91).
    RUN_SIMULATE_BUDGET_EXCEEDED: str = ""
    SANDBOX_IMAGE: str = "base"  # E2B template name or ID
    SANDBOX_TIMEOUT_SECONDS: int = 1800  # Task 83: sandbox lifetime cap (default 30 min)

    # Secrets Management (Vault & Doppler)
    VAULT_ADDR: str = "http://127.0.0.1:8200"
    VAULT_TOKEN: str = ""
    VAULT_PATH: str = "devorbyx/dev"

    # Cryptographic & Auth Secrets
    AUTH_SECRET: str = ""
    JWT_SECRET: str = ""
    ENCRYPTION_KEY: str = ""
    INTERNAL_API_SECRET: str = ""

    # Repository Ingestion & Storage
    CLONE_BASE_DIR: str = "/tmp/devorbit/clones"
    REPO_CLONE_TIMEOUT_SECONDS: int = 60

    # GitHub App Integration
    GITHUB_APP_ID: str | None = None
    GITHUB_APP_PRIVATE_KEY: str | None = None
    GITHUB_APP_WEBHOOK_SECRET: str | None = None
    GITHUB_WEBHOOK_SECRET: str | None = None
    GITHUB_CLIENT_ID: str | None = None
    GITHUB_CLIENT_SECRET: str | None = None

    # LLM Providers & Proxy
    ANTHROPIC_API_KEY: str | None = None
    OPENAI_API_KEY: str | None = None
    GEMINI_API_KEY: str | None = None
    LITELLM_PROXY_URL: str | None = "http://localhost:4000"
    LITELLM_MASTER_KEY: str | None = None
    RUN_PLAN_MODEL: str = "gpt-4o-mini"

    # AI Context Assembly (Project Brain system prompt)
    AI_CONTEXT_MODEL: str = "gpt-4o"
    AI_CONTEXT_TOKEN_BUDGET: int = 60000
    AI_CONTEXT_RAG_LIMIT: int = 25

    # SOC2 Audit-Archive Cold Storage (Task 184) — S3-compatible (AWS S3 / R2 / MinIO)
    # Bucket is provisioned with Object Lock (WORM); worker creds are PutObject-only
    # (no DeleteObject), enforced at the IAM/infra layer. See `docs/adr/`.
    S3_ARCHIVE_BUCKET: str | None = None
    S3_ARCHIVE_ENDPOINT_URL: str | None = None  # e.g. https://<acct>.r2.cloudflarestorage.com
    S3_ARCHIVE_REGION: str = "us-east-1"
    S3_ARCHIVE_ACCESS_KEY: str | None = None
    S3_ARCHIVE_SECRET_KEY: str | None = None
    AUDIT_ARCHIVE_RETENTION_DAYS: int = 90
    AUDIT_ARCHIVE_PRESIGN_EXPIRES_SECONDS: int = 86400  # 24h auditor download windows

    # BigQuery Data Warehousing (Task 189)
    BIGQUERY_PROJECT_ID: str | None = None
    BIGQUERY_DATASET_ID: str = "devorbyx_analytics"
    BIGQUERY_LOCATION: str = "US"
    BIGQUERY_CREDENTIALS_JSON: str | None = None
    BIGQUERY_CREDENTIALS_PATH: str | None = None

    # Error Tracking & Application Monitoring (Sentry / Task 121)
    SENTRY_DSN: str | None = None
    NEXT_PUBLIC_SENTRY_DSN: str | None = None
    SENTRY_ENVIRONMENT: str | None = None
    SENTRY_TRACES_SAMPLE_RATE: float = 1.0

    # Production & Billing Constraints (Task 185)
    NODE_ENV: str | None = None
    STRIPE_SECRET_KEY: str | None = None
    MOCK_LLM_RESPONSES: str | bool | None = None
    NEXT_PUBLIC_BYPASS_AUTH: str | bool | None = None

    def require_internal_api_secret(self) -> str:
        """Return the configured credential for outgoing internal requests."""
        secret = self.INTERNAL_API_SECRET.strip()
        if not secret:
            raise RuntimeError("INTERNAL_API_SECRET is not configured")
        return secret

    @model_validator(mode="after")
    def validate_production_mode(self) -> "Settings":
        import os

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
                raise ValueError("Stripe secret key must start with sk_live_ in production")

        # 2. Development Bypass Flags Rejection
        def _check_truthy(v):
            return v is True or (
                isinstance(v, str) and v.strip().lower() in ("true", "1", "yes", "on")
            )

        if _check_truthy(self.MOCK_LLM_RESPONSES) or _check_truthy(os.getenv("MOCK_LLM_RESPONSES")):
            raise ValueError("MOCK_LLM_RESPONSES cannot be enabled in production")

        if _check_truthy(self.NEXT_PUBLIC_BYPASS_AUTH) or _check_truthy(
            os.getenv("NEXT_PUBLIC_BYPASS_AUTH")
        ):
            raise ValueError("NEXT_PUBLIC_BYPASS_AUTH cannot be enabled in production")

        if self.RUN_AGENT_LLM_STUB or os.getenv("RUN_AGENT_LLM_STUB"):
            raise ValueError("RUN_AGENT_LLM_STUB test hook cannot be enabled in production")

        # 3. Infrastructure Localhost Rejection
        if "localhost" in self.DATABASE_URL or "127.0.0.1" in self.DATABASE_URL:
            raise ValueError("DATABASE_URL cannot point to localhost/127.0.0.1 in production")

        if "devorbyx:devorbyx@localhost:5432" in self.DATABASE_URL:
            raise ValueError(
                "DATABASE_URL cannot use default development credentials in production"
            )

        if "localhost" in self.REDIS_URL or "127.0.0.1" in self.REDIS_URL:
            raise ValueError("REDIS_URL cannot point to localhost/127.0.0.1 in production")

        if "localhost" in self.TEMPORAL_ADDRESS or "127.0.0.1" in self.TEMPORAL_ADDRESS:
            raise ValueError("TEMPORAL_ADDRESS cannot point to localhost/127.0.0.1 in production")

        for name in ("AUTH_SECRET", "JWT_SECRET", "ENCRYPTION_KEY", "INTERNAL_API_SECRET"):
            if not getattr(self, name).strip():
                raise ValueError(f"{name} is not configured")

        # 4. Dev Secret Placeholders
        for ph in ["devorbyx_dev", "replace_in_prod", "must_be_set_in_vault"]:
            if ph in self.AUTH_SECRET:
                raise ValueError("AUTH_SECRET contains development placeholder in production")
            if ph in self.JWT_SECRET:
                raise ValueError("JWT_SECRET contains development placeholder in production")
            if ph in self.ENCRYPTION_KEY:
                raise ValueError("ENCRYPTION_KEY contains development placeholder in production")
            if ph in self.INTERNAL_API_SECRET:
                raise ValueError(
                    "INTERNAL_API_SECRET contains development placeholder in production"
                )

        # 5. LLM Mock Keys
        if self.ANTHROPIC_API_KEY and (
            self.ANTHROPIC_API_KEY.startswith("mock_") or "mock" in self.ANTHROPIC_API_KEY
        ):
            raise ValueError("ANTHROPIC_API_KEY cannot be a mock key in production")

        if self.OPENAI_API_KEY and (
            self.OPENAI_API_KEY.startswith("mock_") or "mock" in self.OPENAI_API_KEY
        ):
            raise ValueError("OPENAI_API_KEY cannot be a mock key in production")

        # 6. Localhost App URL
        if "localhost" in self.NEXT_PUBLIC_APP_URL or "127.0.0.1" in self.NEXT_PUBLIC_APP_URL:
            raise ValueError("NEXT_PUBLIC_APP_URL cannot point to localhost in production")

        return self


settings = Settings()
