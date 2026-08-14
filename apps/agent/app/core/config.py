from typing import Literal, Optional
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

    # Infrastructure
    DATABASE_URL: str = "postgresql://devorbyx:devorbyx@localhost:5432/devorbyx"
    REDIS_URL: str = "redis://localhost:6379"
    TEMPORAL_ADDRESS: str = "localhost:7233"

    # Secrets Management (Vault & Doppler)
    VAULT_ADDR: str = "http://127.0.0.1:8200"
    VAULT_TOKEN: str = "devorbyx-vault-root-token"
    VAULT_PATH: str = "devorbyx/dev"
    DOPPLER_TOKEN: Optional[str] = None
    DOPPLER_CONFIG: Optional[str] = None

    # Cryptographic & Auth Secrets
    AUTH_SECRET: str = "devorbyx_dev_auth_secret_32chars_long_key!!"
    JWT_SECRET: str = "devorbyx_dev_jwt_secret_32chars_long_key!!"
    ENCRYPTION_KEY: str = "devorbyx_dev_aes_key_32chars_secure!!"

    # GitHub App Integration
    GITHUB_APP_ID: Optional[str] = None
    GITHUB_APP_PRIVATE_KEY: Optional[str] = None
    GITHUB_WEBHOOK_SECRET: Optional[str] = None
    GITHUB_CLIENT_ID: Optional[str] = None
    GITHUB_CLIENT_SECRET: Optional[str] = None

    # LLM Providers & Proxy
    ANTHROPIC_API_KEY: Optional[str] = None
    OPENAI_API_KEY: Optional[str] = None
    GEMINI_API_KEY: Optional[str] = None
    LITELLM_PROXY_URL: Optional[str] = "http://localhost:4000"
    LITELLM_MASTER_KEY: Optional[str] = None


settings = Settings()
