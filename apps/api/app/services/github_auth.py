import logging
import time
from typing import Any

import httpx
import jwt

from app.core.secrets import secrets_manager

logger = logging.getLogger("devorbyx.services.github_auth")


def generate_github_app_jwt(
    app_id: str | int,
    private_key_pem: str,
    expiration_seconds: int = 600,
) -> str:
    """Generate an RS256 signed JWT for GitHub App authentication.

    Args:
        app_id: The GitHub App identifier.
        private_key_pem: RSA Private Key in PEM format (decoded).
        expiration_seconds: Lifetime of the JWT in seconds (max 600s).

    Returns:
        Encoded RS256 JWT string.
    """
    now = int(time.time())
    payload: dict[str, Any] = {
        "iat": now - 60,  # 60-second margin for clock skew
        "exp": now + expiration_seconds,
        "iss": str(app_id),
    }
    return jwt.encode(payload, private_key_pem, algorithm="RS256")


async def get_installation_access_token(
    installation_id: int | str | None,
    app_id: str | int | None = None,
    private_key_pem: str | None = None,
    client: httpx.AsyncClient | None = None,
) -> str:
    """Obtain a short-lived GitHub App installation access token ephemerally.

    Args:
        installation_id: Target GitHub App installation ID.
        app_id: Optional GitHub App ID override.
        private_key_pem: Optional RSA private key PEM override.
        client: Optional httpx.AsyncClient instance.

    Returns:
        Ephemeral installation access token string, or empty string if not configured.
    """
    if installation_id is None:
        return ""

    clean_inst_id = str(installation_id).strip()
    if not clean_inst_id or clean_inst_id == "0":
        return ""

    resolved_app_id = app_id
    resolved_key = private_key_pem

    if not resolved_app_id or not resolved_key:
        creds = await secrets_manager.get_github_app_credentials()
        resolved_app_id = resolved_app_id or creds.get("app_id")
        resolved_key = resolved_key or creds.get("private_key")

    if not resolved_app_id or not resolved_key:
        logger.warning(
            "GitHub App credentials not configured; "
            "proceeding without installation token for ID %s",
            clean_inst_id,
        )
        return ""

    jwt_token = generate_github_app_jwt(
        app_id=resolved_app_id,
        private_key_pem=resolved_key,
    )

    url = f"https://api.github.com/app/installations/{clean_inst_id}/access_tokens"
    headers = {
        "Authorization": f"Bearer {jwt_token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    }

    should_close = False
    if client is None:
        client = httpx.AsyncClient(timeout=15.0)
        should_close = True

    try:
        res = await client.post(url, headers=headers)
        if res.status_code != 201:
            logger.error(
                "GitHub API returned HTTP %d when requesting installation token for ID %s",
                res.status_code,
                clean_inst_id,
            )
            raise RuntimeError(
                f"Failed to obtain installation token for ID {clean_inst_id}: "
                f"HTTP {res.status_code}"
            )
        data = res.json()
        token = data.get("token")
        if not token:
            raise RuntimeError("GitHub API response did not contain an access token.")
        return token
    finally:
        if should_close:
            await client.aclose()
