import base64
from pathlib import Path

import pytest

from app.core.config import Settings
from app.core.secrets import SecretsManager

SAMPLE_PEM = """-----BEGIN RSA PRIVATE KEY-----
MIIEowIBAAKCAQEA0+m+p7MockRsaPrivateKeyDataForTestingDevOrbitApp
KeyHeaderAndFooterIntegrityCheckOnlyNotARealPrivateKey==
-----END RSA PRIVATE KEY-----"""

SAMPLE_BASE64 = base64.b64encode(SAMPLE_PEM.encode("utf-8")).decode("utf-8")


def test_format_private_key_base64():
    """Verify that format_private_key correctly decodes Base64 PEM strings."""
    decoded = SecretsManager.format_private_key(SAMPLE_BASE64)
    assert decoded is not None
    assert decoded.startswith("-----BEGIN RSA PRIVATE KEY-----")
    assert decoded.endswith("-----END RSA PRIVATE KEY-----")


def test_format_private_key_escaped_newlines():
    """Verify handling of escaped newlines (\\n)."""
    escaped = SAMPLE_PEM.replace("\n", "\\n")
    formatted = SecretsManager.format_private_key(escaped)
    assert formatted == SAMPLE_PEM
    assert "\n" in formatted


def test_format_private_key_raw():
    """Verify handling of raw multiline PEM strings."""
    formatted = SecretsManager.format_private_key(SAMPLE_PEM)
    assert formatted == SAMPLE_PEM


def test_format_private_key_empty():
    """Verify handling of None and empty strings."""
    assert SecretsManager.format_private_key(None) is None
    assert SecretsManager.format_private_key("") is None
    assert SecretsManager.format_private_key("   ") is None


@pytest.mark.asyncio
async def test_get_github_app_credentials_fallback(monkeypatch):
    """Verify get_github_app_credentials uses settings and decodes private_key."""
    monkeypatch.setattr("app.core.secrets.settings.GITHUB_APP_ID", "554433")
    monkeypatch.setattr("app.core.secrets.settings.GITHUB_APP_WEBHOOK_SECRET", "whsec_test_abc123")
    monkeypatch.setattr("app.core.secrets.settings.GITHUB_APP_PRIVATE_KEY", SAMPLE_BASE64)

    mgr = SecretsManager(
        vault_addr="http://127.0.0.1:59999",  # Unreachable port to force fallback
        vault_token="dummy",
        default_path="devorbyx/dev",
    )

    creds = await mgr.get_github_app_credentials()
    assert creds["app_id"] == "554433"
    assert creds["webhook_secret"] == "whsec_test_abc123"
    assert creds["private_key"] is not None
    assert creds["private_key"].startswith("-----BEGIN RSA PRIVATE KEY-----")


def test_settings_github_app_fields():
    """Verify Settings includes GITHUB_APP_WEBHOOK_SECRET and GITHUB_APP_ID."""
    s = Settings(
        GITHUB_APP_ID="12345",
        GITHUB_APP_WEBHOOK_SECRET="wh_secret_xyz",
        GITHUB_APP_PRIVATE_KEY=SAMPLE_BASE64,
    )
    assert s.GITHUB_APP_ID == "12345"
    assert s.GITHUB_APP_WEBHOOK_SECRET == "wh_secret_xyz"
    assert s.GITHUB_APP_PRIVATE_KEY == SAMPLE_BASE64


def test_gitignore_contains_pem():
    """Verify that root .gitignore contains *.pem."""
    repo_root = Path(__file__).resolve().parents[3]
    gitignore_file = repo_root / ".gitignore"
    assert gitignore_file.exists(), f".gitignore not found at {gitignore_file}"
    content = gitignore_file.read_text(encoding="utf-8")
    lines = [line.strip() for line in content.splitlines()]
    assert "*.pem" in lines, "*.pem is missing from root .gitignore"
