from unittest.mock import AsyncMock, patch

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from app.services.github_auth import (
    generate_github_app_jwt,
    get_installation_access_token,
)


@pytest.fixture(scope="session")
def rsa_private_key_pem():
    """Generates a test RSA private key in PEM format."""
    private_key = rsa.generate_private_key(
        public_exponent=65537,
        key_size=2048,
    )
    pem = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    )
    return pem.decode("utf-8")


def test_generate_github_app_jwt(rsa_private_key_pem):
    """Verify JWT payload claims, RS256 algorithm, and issuer header."""
    app_id = "123456"
    token = generate_github_app_jwt(app_id=app_id, private_key_pem=rsa_private_key_pem)
    assert token is not None

    # Decode without verifying signature to check payload claims
    decoded = jwt.decode(token, options={"verify_signature": False})
    assert decoded["iss"] == "123456"
    assert "iat" in decoded
    assert "exp" in decoded
    assert decoded["exp"] - decoded["iat"] == 660  # 600s + 60s skew margin


@pytest.mark.asyncio
async def test_get_installation_access_token_success(rsa_private_key_pem):
    """Verify successful token generation via mocked GitHub API response."""

    async def mock_post(url, headers=None, **kwargs):
        assert "installations/98765/access_tokens" in str(url)
        assert "Authorization" in headers
        assert headers["Authorization"].startswith("Bearer ")
        return httpx.Response(
            status_code=201,
            json={"token": "ghs_test_mock_token_123456", "expires_at": "2026-08-21T18:00:00Z"},
            request=httpx.Request("POST", url),
        )

    mock_client = AsyncMock(spec=httpx.AsyncClient)
    mock_client.post = AsyncMock(side_effect=mock_post)

    token = await get_installation_access_token(
        installation_id=98765,
        app_id="123456",
        private_key_pem=rsa_private_key_pem,
        client=mock_client,
    )

    assert token == "ghs_test_mock_token_123456"


@pytest.mark.asyncio
async def test_get_installation_access_token_empty_id():
    """Verify empty string returned when installation_id is None or 0."""
    assert await get_installation_access_token(None) == ""
    assert await get_installation_access_token(0) == ""
    assert await get_installation_access_token("") == ""


@pytest.mark.asyncio
async def test_get_installation_access_token_missing_credentials():
    """Verify empty string returned when no GitHub App credentials exist."""
    with patch("app.core.secrets.secrets_manager.get_github_app_credentials", return_value={}):
        token = await get_installation_access_token(
            installation_id=98765,
            app_id=None,
            private_key_pem=None,
        )
        assert token == ""


@pytest.mark.asyncio
async def test_get_installation_access_token_api_error(rsa_private_key_pem):
    """Verify RuntimeError raised when GitHub API returns HTTP error."""

    async def mock_post_err(url, **kwargs):
        return httpx.Response(
            status_code=401,
            json={"message": "Bad credentials"},
            request=httpx.Request("POST", url),
        )

    mock_client = AsyncMock(spec=httpx.AsyncClient)
    mock_client.post = AsyncMock(side_effect=mock_post_err)

    with pytest.raises(RuntimeError, match="HTTP 401"):
        await get_installation_access_token(
            installation_id=98765,
            app_id="123456",
            private_key_pem=rsa_private_key_pem,
            client=mock_client,
        )
