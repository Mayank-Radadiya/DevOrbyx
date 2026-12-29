import { describe, it, expect } from "bun:test";
import { encrypt, decrypt, getDerivedKey } from "@/lib/encryption";

describe("Task 118: Cryptographic Encryption Utility (AES-256-GCM)", () => {
  const TEST_SECRET = "super_secret_siem_token_12345!@#$%^&*()";
  const TEST_KEY = "custom_test_master_encryption_key_32bytes!";

  it("successfully derives a 32-byte key from string", () => {
    const key = getDerivedKey(TEST_KEY);
    expect(key).toBeInstanceOf(Buffer);
    expect(key.length).toBe(32);
  });

  it("encrypts and decrypts a plaintext secret (roundtrip)", () => {
    const ciphertext = encrypt(TEST_SECRET, TEST_KEY);

    expect(ciphertext).toBeDefined();
    expect(ciphertext).not.toBe(TEST_SECRET);
    expect(ciphertext).not.toContain(TEST_SECRET);

    // Format should be iv:tag:ciphertext (3 parts separated by colons)
    const parts = ciphertext.split(":");
    expect(parts.length).toBe(3);
    expect(parts[0].length).toBe(24); // 12 bytes = 24 hex chars
    expect(parts[1].length).toBe(32); // 16 bytes = 32 hex chars
    expect(parts[2].length).toBeGreaterThan(0);

    const decrypted = decrypt(ciphertext, TEST_KEY);
    expect(decrypted).toBe(TEST_SECRET);
  });

  it("produces distinct ciphertexts for identical plaintexts (non-deterministic IV)", () => {
    const cipher1 = encrypt(TEST_SECRET, TEST_KEY);
    const cipher2 = encrypt(TEST_SECRET, TEST_KEY);

    expect(cipher1).not.toBe(cipher2);

    expect(decrypt(cipher1, TEST_KEY)).toBe(TEST_SECRET);
    expect(decrypt(cipher2, TEST_KEY)).toBe(TEST_SECRET);
  });

  it("handles empty strings safely", () => {
    expect(encrypt("")).toBe("");
    expect(decrypt("")).toBe("");
  });

  it("throws an error when decrypting malformed payloads", () => {
    expect(() => decrypt("not-a-valid-encrypted-string", TEST_KEY)).toThrow(
      /Invalid encrypted payload format/
    );
    expect(() => decrypt("iv:tag", TEST_KEY)).toThrow(/Invalid encrypted payload format/);
    expect(() => decrypt("::", TEST_KEY)).toThrow(/Encrypted payload contains empty components/);
  });

  it("fails to decrypt if payload or auth tag has been tampered with", () => {
    const ciphertext = encrypt(TEST_SECRET, TEST_KEY);
    const parts = ciphertext.split(":");

    // Corrupt the ciphertext
    const corruptedData =
      parts[0] +
      ":" +
      parts[1] +
      ":" +
      parts[2].slice(0, -2) +
      (parts[2].endsWith("a") ? "b" : "a");

    expect(() => decrypt(corruptedData, TEST_KEY)).toThrow();

    // Corrupt the auth tag
    const corruptedTag =
      parts[0] + ":" + (parts[1].startsWith("a") ? "b" : "a") + parts[1].slice(1) + ":" + parts[2];

    expect(() => decrypt(corruptedTag, TEST_KEY)).toThrow();
  });

  it("fails to decrypt with a different encryption key", () => {
    const ciphertext = encrypt(TEST_SECRET, "original_key_12345");
    expect(() => decrypt(ciphertext, "different_wrong_key_67890")).toThrow();
  });
});

it("requires encryption configuration when a master key is not passed", () => {
  const previous = process.env.ENCRYPTION_KEY;
  delete process.env.ENCRYPTION_KEY;
  try {
    expect(() => encrypt("test credential")).toThrow("ENCRYPTION_KEY is not configured");
  } finally {
    if (previous !== undefined) process.env.ENCRYPTION_KEY = previous;
  }
});
