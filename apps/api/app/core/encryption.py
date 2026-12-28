import hashlib
import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import settings

IV_LENGTH_BYTES = 12  # Standard 96-bit IV recommended for GCM


def get_derived_key(custom_key: str | None = None) -> bytes:
    """Derives a 32-byte (256-bit) cryptographic key using SHA-256

    from the master ENCRYPTION_KEY environment variable.
    """
    raw_key = custom_key or settings.ENCRYPTION_KEY
    if not raw_key.strip():
        raise RuntimeError("ENCRYPTION_KEY is not configured")
    return hashlib.sha256(raw_key.encode("utf-8")).digest()


def encrypt(text: str, custom_key: str | None = None) -> str:
    """Encrypts a plaintext string using AES-256-GCM.

    Output format: `<iv_hex>:<auth_tag_hex>:<ciphertext_hex>`
    Matches Node.js implementation in apps/web/src/lib/encryption.ts.
    """
    if not text:
        return ""

    key = get_derived_key(custom_key)
    aesgcm = AESGCM(key)
    iv = os.urandom(IV_LENGTH_BYTES)

    # AESGCM.encrypt in cryptography appends the 16-byte authentication tag
    # to the end of the ciphertext bytes.
    ct_and_tag = aesgcm.encrypt(iv, text.encode("utf-8"), None)
    ciphertext = ct_and_tag[:-16]
    auth_tag = ct_and_tag[-16:]

    return f"{iv.hex()}:{auth_tag.hex()}:{ciphertext.hex()}"


def decrypt(hash_str: str, custom_key: str | None = None) -> str:
    """Decrypts an AES-256-GCM serialized payload string.

    Expected format: `<iv_hex>:<auth_tag_hex>:<ciphertext_hex>`
    Matches Node.js implementation in apps/web/src/lib/encryption.ts.
    """
    if not hash_str:
        return ""

    parts = hash_str.split(":")
    if len(parts) != 3:
        raise ValueError(
            "Invalid encrypted payload format. Expected '<iv_hex>:<auth_tag_hex>:<ciphertext_hex>'."
        )

    iv_hex, tag_hex, ct_hex = parts
    if not iv_hex or not tag_hex or ct_hex is None:
        raise ValueError("Encrypted payload contains empty components.")

    iv = bytes.fromhex(iv_hex)
    auth_tag = bytes.fromhex(tag_hex)
    ciphertext = bytes.fromhex(ct_hex)

    key = get_derived_key(custom_key)
    aesgcm = AESGCM(key)

    # Reassemble ciphertext + tag for cryptography AESGCM.decrypt
    decrypted_bytes = aesgcm.decrypt(iv, ciphertext + auth_tag, None)
    return decrypted_bytes.decode("utf-8")
