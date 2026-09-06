from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application configuration and base environment settings."""

    model_config = SettingsConfigDict(
        env_file=(".env", ".env.local"),
        env_file_encoding="utf-8",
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
    SANDBOX_PROVIDER: str = "docker"  # 'docker' (= spec's 'local') | 'e2b'
    # Test hook: JSON array of scripted agent actions (see agent_loop._default_llm)
    RUN_AGENT_LLM_STUB: str = ""
    # Test hook: raise AgentBudgetExceededError on first LLM call (Task 91).
    RUN_SIMULATE_BUDGET_EXCEEDED: str = ""
    SANDBOX_IMAGE: str = "python:3.12"  # must include git for the commit tool
    SANDBOX_TIMEOUT_SECONDS: int = 1800  # Task 83: sandbox lifetime cap (default 30 min)

    # Secrets Management (Vault & Doppler)
    VAULT_ADDR: str = "http://127.0.0.1:8200"
    VAULT_TOKEN: str = "devorbyx-vault-root-token"
    VAULT_PATH: str = "devorbyx/dev"

    # Cryptographic & Auth Secrets
    AUTH_SECRET: str = "devorbyx_dev_auth_secret_32chars_long_key!!"
    JWT_SECRET: str = "devorbyx_dev_jwt_secret_32chars_long_key!!"
    ENCRYPTION_KEY: str = "devorbyx_dev_aes_key_32chars_secure!!"
    INTERNAL_API_SECRET: str = "devorbyx_dev_internal_api_secret_32chars_long!!"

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

    # Error Tracking & Application Monitoring (Sentry / Task 121)
    SENTRY_DSN: str | None = None
    NEXT_PUBLIC_SENTRY_DSN: str | None = None
    SENTRY_ENVIRONMENT: str | None = None
    SENTRY_TRACES_SAMPLE_RATE: float = 1.0


settings = Settings()
