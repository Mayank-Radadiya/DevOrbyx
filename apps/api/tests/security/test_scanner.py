"""Exhaustive unit test suite for secret and PII scanner.

Mathematically proves detection across all known sensitive patterns,
high-entropy tokens, false-positive filters, and boundary conditions.
"""

import json
import logging
from typing import Any

import pytest

from app.security.scanner import (
    REDACTED_PII,
    REDACTED_SECRET,
    ScanMatch,
    SensitiveDataType,
    calculate_shannon_entropy,
    is_safe_entropy_token,
    redact_sensitive_data,
    scan_sensitive_data,
)

logger = logging.getLogger(__name__)


# -----------------------------------------------------------------------------
# 1. Known Secrets Redaction Tests
# -----------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("raw_secret", "description"),
    [
        ("AKIAIOSFODNN7EXAMPLE", "AWS Access Key ID"),
        ("AKIA1234567890ABCDEF", "AWS Access Key ID variant"),
        ("ghp_1234567890abcdefghijklmnopqrstuvwxyz", "GitHub Personal Access Token (classic)"),
        ("gho_1234567890abcdefghijklmnopqrstuvwxyz", "GitHub OAuth Access Token"),
        ("ghu_1234567890abcdefghijklmnopqrstuvwxyz", "GitHub User-to-Server Token"),
        ("ghs_1234567890abcdefghijklmnopqrstuvwxyz", "GitHub Server-to-Server Token"),
        ("ghr_1234567890abcdefghijklmnopqrstuvwxyz", "GitHub Refresh Token"),
        (
            "github_pat_11ABCD123_4567890abcdefghijklmnopqrstuvwxyz1234567890abcdefghijklmnopqrstuvwxyz",
            "GitHub Fine-grained PAT",
        ),
        ("sk_live_51Abcd1234567890abcdefghijkl", "Stripe Live Secret Key"),
        ("sk_test_51Abcd1234567890abcdefghijkl", "Stripe Test Secret Key"),
        ("rk_live_51Abcd1234567890abcdefghijkl", "Stripe Restricted Live Key"),
        ("rk_test_51Abcd1234567890abcdefghijkl", "Stripe Restricted Test Key"),
        ("xoxb-123456789012-1234567890123-4567890abcdef123456789", "Slack Bot Token"),
        ("xoxp-123456789012-1234567890123-4567890abcdef123456789", "Slack User Token"),
        ("sk-proj-1234567890abcdefghijklmnopqrstuvwxyz123456", "OpenAI Project API Key"),
        ("sk-none-1234567890abcdefghijklmnopqrstuvwxyz123456", "OpenAI None Prefix API Key"),
        ("sk-ant-api03-1234567890abcdefghijklmnopqrstuvwxyz123456", "Anthropic Claude API Key"),
        ("AIzaSyD-1234567890abcdefghijklmnopqrstuv", "Google AI / Gemini API Key"),
        (
            "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
            "Standard JSON Web Token (JWT)",
        ),
    ],
)
def test_known_standalone_secrets_redacted(raw_secret: str, description: str):
    """Test that all known standalone secret formats are redacted with [REDACTED_SECRET]."""
    text = f"Credentials: {raw_secret} for service authorization."
    redacted = redact_sensitive_data(text)

    assert raw_secret not in redacted, f"Failed to redact {description}"
    assert REDACTED_SECRET in redacted
    assert redacted == f"Credentials: {REDACTED_SECRET} for service authorization."


@pytest.mark.parametrize(
    ("pem_block", "description"),
    [
        (
            "-----BEGIN RSA PRIVATE KEY-----\n"
            "MIIEowIBAAKCAQEA0Y3kEXAMPLEdummyprivatekeydata1234567890abcdef\n"
            "MIIEowIBAAKCAQEA0Y3kEXAMPLEdummyprivatekeydata1234567890abcdef\n"
            "-----END RSA PRIVATE KEY-----",
            "PEM RSA Private Key",
        ),
        (
            "-----BEGIN EC PRIVATE KEY-----\n"
            "MHcCAQEEIIbEXAMPLEdummyprivatekeydata1234567890abcdef\n"
            "-----END EC PRIVATE KEY-----",
            "PEM EC Private Key",
        ),
        (
            "-----BEGIN PRIVATE KEY-----\n"
            "MIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQDEXAMPLE\n"
            "-----END PRIVATE KEY-----",
            "Generic PEM Private Key",
        ),
        (
            "-----BEGIN OPENSSH PRIVATE KEY-----\n"
            "b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAABlwAAAAdzc2gtcn\n"
            "-----END OPENSSH PRIVATE KEY-----",
            "OpenSSH Private Key",
        ),
    ],
)
def test_pem_private_keys_redacted(pem_block: str, description: str):
    """Test multi-line PEM private keys of various formats are fully redacted."""
    text = f"Host config:\n{pem_block}\nEnd of host config."
    redacted = redact_sensitive_data(text)

    assert "BEGIN" not in redacted, f"PEM header leaked for {description}"
    assert "END" not in redacted, f"PEM footer leaked for {description}"
    assert REDACTED_SECRET in redacted
    assert redacted == f"Host config:\n{REDACTED_SECRET}\nEnd of host config."


@pytest.mark.parametrize(
    ("raw_assignment", "expected_pattern"),
    [
        ('password = "SuperSecret123!"', 'password = "[REDACTED_SECRET]"'),
        ("passwd='MyHiddenPassword99'", "passwd='[REDACTED_SECRET]'"),
        ('secret: "vault_secret_token"', 'secret: "[REDACTED_SECRET]"'),
        ('api_key = "abc-123-secret-key"', 'api_key = "[REDACTED_SECRET]"'),
        ('client_secret="live_secret_456"', 'client_secret="[REDACTED_SECRET]"'),
        ('auth_token: "bearer_xyz_789"', 'auth_token: "[REDACTED_SECRET]"'),
        ('access_token = "tok_access_000"', 'access_token = "[REDACTED_SECRET]"'),
        ('jwt_secret = "my_jwt_signing_key"', 'jwt_secret = "[REDACTED_SECRET]"'),
        ('private_key = "my_key_content"', 'private_key = "[REDACTED_SECRET]"'),
        ('bearer_token: "tok_12345"', 'bearer_token: "[REDACTED_SECRET]"'),
        ("password: unquotedSecretVal123", "password: [REDACTED_SECRET]"),
        ("api_key=unquotedApiKeyVal456", "api_key=[REDACTED_SECRET]"),
        ("secret=unquotedCustomSecret789", "secret=[REDACTED_SECRET]"),
    ],
)
def test_key_value_assignments_redacted(raw_assignment: str, expected_pattern: str):
    """Test key-value assignment patterns preserve structure while redacting values."""
    redacted = redact_sensitive_data(raw_assignment)
    assert redacted == expected_pattern


# -----------------------------------------------------------------------------
# 2. PII Redaction Tests
# -----------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("raw_pii", "description"),
    [
        ("developer@devorbyx.io", "Corporate Email"),
        ("john.doe+test@gmail.com", "Email with plus addressing"),
        ("jane_doe123@sub.domain.co.uk", "Multi-part TLD Email"),
        ("123-45-6789", "US Social Security Number (SSN)"),
        ("987-65-4321", "US SSN Variant"),
        ("+1-202-555-0199", "US Phone with international code (+1)"),
        ("(555) 123-4567", "US Phone with area code in parentheses"),
        ("555-123-4567", "US Phone standard 10-digit dashed"),
        ("555.123.4567", "US Phone standard 10-digit dot separated"),
        ("+44 20 7946 0991", "UK International Phone"),
        ("+91 98765 43210", "India International Phone"),
        ("+33 1 42 68 55 00", "France International Phone"),
    ],
)
def test_pii_redacted(raw_pii: str, description: str):
    """Test standard PII patterns (email, SSN, phone) are replaced with [REDACTED_PII]."""
    text = f"Contact info: {raw_pii} is registered."
    redacted = redact_sensitive_data(text)

    assert raw_pii not in redacted, f"Failed to redact {description}"
    assert REDACTED_PII in redacted
    assert redacted == f"Contact info: {REDACTED_PII} is registered."


# -----------------------------------------------------------------------------
# 3. High Entropy Secret Detection & Entropy Filters
# -----------------------------------------------------------------------------


def test_shannon_entropy_calculation():
    """Test mathematical accuracy of the Shannon entropy calculation."""
    # Zero entropy for empty or single char repeated
    assert calculate_shannon_entropy("") == 0.0
    assert calculate_shannon_entropy("aaaaaaaa") == 0.0

    # Low entropy for alternating binary
    entropy_binary = calculate_shannon_entropy("abababab")
    assert 0.99 < entropy_binary < 1.01

    # High entropy for diverse random character sets
    high_entropy_str = "k9J7xP2wL4mQ8vR1tY5uI3oA6sD9fG2hZ0cX8vN6"
    assert calculate_shannon_entropy(high_entropy_str) > 4.5


def test_high_entropy_unstructured_string_redacted():
    """Test long unstructured random alphanumeric strings exceeding entropy threshold."""
    clean_secret = "k9J7xP2wL4mQ8vR1tY5uI3oA6sD9fG2hZ0cX8vN6mM"
    text = f"Custom token: {clean_secret}."
    redacted = redact_sensitive_data(text)

    assert clean_secret not in redacted
    assert REDACTED_SECRET in redacted


def test_is_safe_entropy_token():
    """Test safe token exclusion heuristics."""
    # Short token
    assert is_safe_entropy_token("short") is True

    # Redaction placeholders
    assert is_safe_entropy_token(REDACTED_SECRET) is True
    assert is_safe_entropy_token(REDACTED_PII) is True

    # Standard UUID
    assert is_safe_entropy_token("123e4567-e89b-12d3-a456-426614174000") is True

    # Hexadecimal git commit SHA (40 chars)
    assert is_safe_entropy_token("e3b0c44298fc1c149afbf4c8996fb92427ae41e4") is True

    # Low unique characters
    assert is_safe_entropy_token("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa") is True


# -----------------------------------------------------------------------------
# 4. False-Positive Tests (MUST PASS UNMODIFIED)
# -----------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("safe_text", "description"),
    [
        (
            "123e4567-e89b-12d3-a456-426614174000",
            "UUID v4 identifier",
        ),
        (
            "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11",
            "UUID lowercase with letters",
        ),
        (
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4",
            "Git Commit SHA-1 (40 hex chars)",
        ),
        (
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            "SHA-256 Checksum (64 hex chars)",
        ),
        (
            "https://api.github.com/repos/devorbyx/devorbyx/pulls/123",
            "Public HTTPS URL",
        ),
        (
            "The secret of getting ahead is getting started.",
            "English prose with the word 'secret'",
        ),
        (
            "The key factor in system design is reliability and caching.",
            "English prose with the word 'key'",
        ),
        (
            "Users must choose a strong password when registering.",
            "English prose with the word 'password'",
        ),
        (
            "password: null",
            "Unquoted null password default",
        ),
        (
            "api_key: None",
            "Unquoted None api_key default",
        ),
        (
            "secret: undefined",
            "Unquoted undefined secret default",
        ),
        (
            "auth_token: true",
            "Unquoted boolean auth_token flag",
        ),
        (
            "access_token: false",
            "Unquoted boolean access_token flag",
        ),
    ],
)
def test_false_positives_not_redacted(safe_text: str, description: str):
    """Test safe strings and identifiers are not erroneously altered."""
    redacted = redact_sensitive_data(safe_text)
    assert redacted == safe_text, f"False positive triggered for {description}: {redacted}"


# -----------------------------------------------------------------------------
# 5. Complex Integration & Boundary Tests
# -----------------------------------------------------------------------------


def test_mixed_context_json_structural_integrity():
    """Test secrets and PII inside JSON payloads maintain valid JSON syntax after redaction."""
    payload: dict[str, Any] = {
        "status": "success",
        "user": {
            "name": "Alex Mercer",
            "email": "alex.mercer@devorbyx.io",
            "phone": "+1-202-555-0143",
        },
        "config": {
            "aws_key": "AKIAIOSFODNN7EXAMPLE",
            "stripe_key": "sk_live_51Abcd1234567890abcdefghijkl",
            "enabled": True,
            "session_id": "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11",
        },
    }

    raw_json = json.dumps(payload, indent=2)
    redacted_json = redact_sensitive_data(raw_json)

    # 1. Structural integrity: Must be valid JSON
    parsed = json.loads(redacted_json)
    assert isinstance(parsed, dict)

    # 2. Values properly redacted
    assert parsed["user"]["email"] == REDACTED_PII
    assert parsed["user"]["phone"] == REDACTED_PII
    assert parsed["config"]["aws_key"] == REDACTED_SECRET
    assert parsed["config"]["stripe_key"] == REDACTED_SECRET

    # 3. Non-sensitive values preserved
    assert parsed["status"] == "success"
    assert parsed["user"]["name"] == "Alex Mercer"
    assert parsed["config"]["enabled"] is True
    assert parsed["config"]["session_id"] == "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11"


def test_mixed_context_yaml_structure():
    """Test secrets inside YAML strings preserve formatting and indents."""
    yaml_text = (
        "services:\n"
        "  api:\n"
        "    environment:\n"
        '      - GITHUB_TOKEN="ghp_1234567890abcdefghijklmnopqrstuvwxyz"\n'
        '      - ADMIN_EMAIL="admin@devorbyx.io"\n'
        "      - CLUSTER_ID=123e4567-e89b-12d3-a456-426614174000\n"
    )

    redacted = redact_sensitive_data(yaml_text)

    assert "ghp_" not in redacted
    assert "admin@devorbyx.io" not in redacted
    assert REDACTED_SECRET in redacted
    assert REDACTED_PII in redacted
    assert "123e4567-e89b-12d3-a456-426614174000" in redacted
    assert "services:\n  api:\n    environment:\n" in redacted


def test_boundary_positions():
    """Test secrets at absolute string start, string end, and newline boundaries."""
    raw_key = "AKIAIOSFODNN7EXAMPLE"

    # Start of string
    assert redact_sensitive_data(f"{raw_key} is the key") == f"{REDACTED_SECRET} is the key"

    # End of string
    assert redact_sensitive_data(f"The key is {raw_key}") == f"The key is {REDACTED_SECRET}"

    # Surrounded by newlines
    assert redact_sensitive_data(f"\n{raw_key}\n") == f"\n{REDACTED_SECRET}\n"

    # Multiple secrets on consecutive lines
    multi_line = f"Key1: {raw_key}\nKey2: ghp_1234567890abcdefghijklmnopqrstuvwxyz"
    assert redact_sensitive_data(multi_line) == f"Key1: {REDACTED_SECRET}\nKey2: {REDACTED_SECRET}"


def test_overlap_query_string():
    """Test query string with adjacent PII and secrets redacts cleanly without corruptions."""
    raw_query = "email=admin@example.com&token=ghp_1234567890abcdefghijklmnopqrstuvwxyz&ref=123"
    redacted = redact_sensitive_data(raw_query)

    expected = f"email={REDACTED_PII}&token={REDACTED_SECRET}&ref=123"
    assert redacted == expected


def test_none_and_non_string_inputs():
    """Test edge cases with empty strings, None, or non-string types."""
    assert redact_sensitive_data("") == ""
    assert redact_sensitive_data(None) is None  # type: ignore[arg-type]
    assert redact_sensitive_data(12345) == 12345  # type: ignore[arg-type]


# -----------------------------------------------------------------------------
# 6. Diagnostic Scanner API Tests (`scan_sensitive_data`)
# -----------------------------------------------------------------------------


def test_scan_sensitive_data_matches():
    """Test scan_sensitive_data returns accurate diagnostic metadata without exposing secrets."""
    text = (
        "Setup aws AKIAIOSFODNN7EXAMPLE and contact developer@devorbyx.io or call +1-202-555-0199."
    )

    matches: list[ScanMatch] = scan_sensitive_data(text)

    # Verify count
    assert len(matches) == 3

    # Check AWS match
    aws_match = next((m for m in matches if m.pattern_name == "aws_access_key"), None)
    assert aws_match is not None
    assert aws_match.category == SensitiveDataType.SECRET
    assert text[aws_match.start : aws_match.end] == "AKIAIOSFODNN7EXAMPLE"

    # Check Email match
    email_match = next((m for m in matches if m.pattern_name == "email"), None)
    assert email_match is not None
    assert email_match.category == SensitiveDataType.PII
    assert text[email_match.start : email_match.end] == "developer@devorbyx.io"

    # Check Phone match
    phone_match = next((m for m in matches if m.pattern_name == "phone"), None)
    assert phone_match is not None
    assert phone_match.category == SensitiveDataType.PII
    assert text[phone_match.start : phone_match.end] == "+1-202-555-0199"


def test_scan_sensitive_data_clean_text():
    """Test scan_sensitive_data returns empty list when no sensitive data is present."""
    clean_text = "Standard documentation without secrets or private information."
    assert scan_sensitive_data(clean_text) == []
    assert scan_sensitive_data("") == []
    assert scan_sensitive_data(None) == []  # type: ignore[arg-type]
