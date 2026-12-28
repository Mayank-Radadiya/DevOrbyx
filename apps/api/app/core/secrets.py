import logging
import os
import time
from typing import Any

import httpx

from app.core.config import settings

logger = logging.getLogger("devorbyx.secrets")


class SecretsManager:
    """DevOrbyx universal secrets management service.

    Integrates with HashiCorp Vault KV-v2 engine and Doppler environment injection
    with intelligent in-memory TTL caching and safe masking.
    """

    def __init__(
        self,
        vault_addr: str | None = None,
        vault_token: str | None = None,
        default_path: str | None = None,
        cache_ttl_seconds: int = 300,
    ):
        self.vault_addr = vault_addr or settings.VAULT_ADDR
        self.vault_token = (vault_token or settings.VAULT_TOKEN).strip()
        self.default_path = default_path or settings.VAULT_PATH
        self.cache_ttl = cache_ttl_seconds
        self._cache: dict[str, dict[str, Any]] = {}

    @staticmethod
    def mask_secret(secret: str | None) -> str:
        """Safely mask secret strings to prevent credential leakage in logs/APIs."""
        if not secret:
            return "[EMPTY]"
        if len(secret) <= 8:
            return "********"
        return f"{secret[:6]}***{secret[-4:]}"

    async def check_health(self) -> dict[str, Any]:
        """Check connection health to HashiCorp Vault."""
        if not self.vault_token:
            return {
                "ok": False,
                "provider": "hashicorp-vault",
                "status_code": None,
                "latency_ms": 0,
                "error": "VAULT_TOKEN is not configured",
            }

        start_time = time.time()
        try:
            async with httpx.AsyncClient(timeout=3.0) as client:
                res = await client.get(
                    f"{self.vault_addr}/v1/sys/health",
                    headers={"X-Vault-Token": self.vault_token},
                )
                latency_ms = round((time.time() - start_time) * 1000, 2)
                is_healthy = res.status_code in (200, 429, 472, 473)
                return {
                    "ok": is_healthy,
                    "provider": "hashicorp-vault",
                    "status_code": res.status_code,
                    "latency_ms": latency_ms,
                    "error": None if is_healthy else f"HTTP {res.status_code}",
                }
        except Exception as e:
            latency_ms = round((time.time() - start_time) * 1000, 2)
            return {
                "ok": False,
                "provider": "hashicorp-vault",
                "status_code": None,
                "latency_ms": latency_ms,
                "error": str(e),
            }

    async def get_secret_dict(self, path: str, bypass_cache: bool = False) -> dict[str, Any]:
        """Fetch all key-value secrets from a KV-v2 path."""
        clean_path = path.removeprefix("secret/").removeprefix("data/")
        cache_key = f"kv:{clean_path}"

        now = time.time()
        if not bypass_cache and cache_key in self._cache:
            entry = self._cache[cache_key]
            if entry["expires_at"] > now:
                return entry["data"]

        if not self.vault_token:
            return {}

        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                res = await client.get(
                    f"{self.vault_addr}/v1/secret/data/{clean_path}",
                    headers={"X-Vault-Token": self.vault_token},
                )

                if res.status_code == 200:
                    payload = res.json()
                    data = payload.get("data", {}).get("data", {})
                    self._cache[cache_key] = {
                        "data": data,
                        "expires_at": now + self.cache_ttl,
                    }
                    return data
                elif res.status_code == 404:
                    logger.warning(f"Vault secret path 'secret/data/{clean_path}' not found.")
                    return {}
                else:
                    logger.warning(f"Vault HTTP {res.status_code} fetching path '{clean_path}'.")
                    return {}
        except Exception as e:
            logger.warning(
                f"Failed to fetch Vault secret path '{clean_path}': {e}. Falling back to env."
            )
            return {}

    async def get_secret(self, key: str, path: str | None = None) -> str | None:
        """Fetch a specific secret key from Vault or fallback to settings/env."""
        target_path = path or self.default_path
        secrets = await self.get_secret_dict(target_path)

        if key in secrets and secrets[key] is not None:
            return str(secrets[key])

        # Fallback to local settings / os.getenv
        val = getattr(settings, key, None)
        if val is not None:
            return str(val)

        return os.getenv(key)

    @staticmethod
    def format_private_key(raw_or_base64: str | None) -> str | None:
        """Decode and normalize GitHub App RSA private key (handles Base64 & raw PEM)."""
        if not raw_or_base64 or not raw_or_base64.strip():
            return None

        cleaned = raw_or_base64.strip()
        if "-----BEGIN" in cleaned:
            return cleaned.replace("\\n", "\n")

        import base64

        try:
            decoded = base64.b64decode(cleaned).decode("utf-8")
            if "-----BEGIN" in decoded:
                return decoded.replace("\\n", "\n")
        except Exception:
            pass

        return cleaned

    async def set_secret_dict(self, path: str, data: dict[str, Any]) -> bool:
        """Write key-value secrets to a KV-v2 path (Task 112 BYOK)."""
        clean_path = path.removeprefix("secret/").removeprefix("data/")
        if not self.vault_token:
            return False

        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                res = await client.post(
                    f"{self.vault_addr}/v1/secret/data/{clean_path}",
                    headers={"X-Vault-Token": self.vault_token},
                    json={"data": data},
                )
                if res.status_code in (200, 204):
                    self._cache[f"kv:{clean_path}"] = {
                        "data": data,
                        "expires_at": time.time() + self.cache_ttl,
                    }
                    return True
                logger.warning(f"Vault HTTP {res.status_code} writing path '{clean_path}'.")
                return False
        except Exception as e:
            logger.warning(f"Failed to write Vault secret path '{clean_path}': {e}")
            return False

    async def delete_secret(self, path: str) -> bool:
        """Soft-delete a KV-v2 secret path (versioned; recoverable via undelete)."""
        clean_path = path.removeprefix("secret/").removeprefix("data/")
        self._cache.pop(f"kv:{clean_path}", None)
        if not self.vault_token:
            return False

        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                res = await client.delete(
                    f"{self.vault_addr}/v1/secret/data/{clean_path}",
                    headers={"X-Vault-Token": self.vault_token},
                )
                return res.status_code in (200, 204, 404)
        except Exception as e:
            logger.warning(f"Failed to delete Vault secret path '{clean_path}': {e}")
            return False

    async def destroy_secret(self, path: str) -> bool:
        """Permanently destroy a KV-v2 secret path incl. all versions + metadata.

        Unlike delete_secret (soft-delete, recoverable via undelete), this
        wipes version data so purged BYOK keys can never be recovered.
        Returns True on 200/204/404 so idempotent purges stay green.
        """
        clean_path = path.removeprefix("secret/").removeprefix("data/")
        self._cache.pop(f"kv:{clean_path}", None)
        if not self.vault_token:
            return False

        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                res = await client.delete(
                    f"{self.vault_addr}/v1/secret/metadata/{clean_path}",
                    headers={"X-Vault-Token": self.vault_token},
                )
                return res.status_code in (200, 204, 404)
        except Exception as e:
            logger.warning(f"Failed to destroy Vault secret path '{clean_path}': {e}")
            return False

    async def get_byok_key(self, org_id: str, provider: str) -> dict[str, Any]:
        """Resolve tenant BYOK (Bring Your Own Key) secret for LLM execution (Task 30)."""
        return await self.get_secret_dict(f"devorbyx/byok/{org_id}/{provider}")

    async def get_github_app_credentials(self) -> dict[str, Any]:
        """Resolve GitHub App private key and webhook secret (Task 41 / GitHub App Registration)."""
        vault_data = await self.get_secret_dict("devorbyx/github-app")
        if vault_data:
            return {
                **vault_data,
                "private_key": self.format_private_key(vault_data.get("private_key")),
            }

        # Fallback to environment variables
        return {
            "app_id": settings.GITHUB_APP_ID,
            "private_key": self.format_private_key(settings.GITHUB_APP_PRIVATE_KEY),
            "webhook_secret": settings.GITHUB_APP_WEBHOOK_SECRET or settings.GITHUB_WEBHOOK_SECRET,
            "client_id": settings.GITHUB_CLIENT_ID,
            "client_secret": settings.GITHUB_CLIENT_SECRET,
        }

    def clear_cache(self) -> None:
        """Clear cached secrets."""
        self._cache.clear()


# Default singleton instance
secrets_manager = SecretsManager()
