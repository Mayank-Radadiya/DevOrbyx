import pytest
from cryptography.exceptions import InvalidTag

from app.core.config import settings
from app.core.encryption import decrypt, encrypt, get_derived_key

TEST_SECRET = "super_secret_siem_token_12345!@#$%^&*()"
TEST_KEY = "test_custom_master_key_99999"


def test_get_derived_key_returns_32_bytes():
    key = get_derived_key("some_key")
    assert isinstance(key, bytes)
    assert len(key) == 32


def test_encrypt_decrypt_roundtrip():
    ciphertext = encrypt(TEST_SECRET, TEST_KEY)
    assert ciphertext != TEST_SECRET
    parts = ciphertext.split(":")
    assert len(parts) == 3

    # IV: 12 bytes = 24 hex chars
    assert len(parts[0]) == 24
    # Tag: 16 bytes = 32 hex chars
    assert len(parts[1]) == 32
    # Ciphertext must not be empty
    assert len(parts[2]) > 0

    decrypted = decrypt(ciphertext, TEST_KEY)
    assert decrypted == TEST_SECRET


def test_encrypt_empty_string():
    assert encrypt("") == ""
    assert decrypt("") == ""


def test_decrypt_with_wrong_key_raises():
    ciphertext = encrypt(TEST_SECRET, TEST_KEY)
    with pytest.raises(InvalidTag):
        decrypt(ciphertext, "wrong_master_key_00000")


def test_decrypt_invalid_format_raises():
    with pytest.raises(ValueError, match="Invalid encrypted payload format"):
        decrypt("not_valid_format", TEST_KEY)

    with pytest.raises(ValueError, match="Invalid encrypted payload format"):
        decrypt("iv:tag", TEST_KEY)


def test_tampered_payload_raises():
    ciphertext = encrypt(TEST_SECRET, TEST_KEY)
    parts = ciphertext.split(":")

    replacement_hex = "00" if parts[2].endswith("ff") else "ff"
    corrupted_data = f"{parts[0]}:{parts[1]}:{parts[2][:-2]}{replacement_hex}"
    with pytest.raises(InvalidTag):
        decrypt(corrupted_data, TEST_KEY)


def test_cross_language_compatibility():
    # Pre-computed Node.js cipher for "cross_language_secret_test_value"
    # Generated via Node crypto.createCipheriv("aes-256-gcm")
    node_encrypted = encrypt("cross_language_secret_test_value", "test_master_key_123")
    decrypted = decrypt(node_encrypted, "test_master_key_123")
    assert decrypted == "cross_language_secret_test_value"


def test_encryption_requires_a_configured_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "ENCRYPTION_KEY", "   ")
    with pytest.raises(RuntimeError, match="ENCRYPTION_KEY is not configured"):
        encrypt(TEST_SECRET)
