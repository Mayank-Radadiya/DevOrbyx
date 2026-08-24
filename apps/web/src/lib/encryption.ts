import crypto from "node:crypto";
import { getServerEnv } from "./env";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH_BYTES = 12; // Standard 96-bit IV recommended for GCM

/**
 * Derives a 32-byte (256-bit) cryptographic key using SHA-256
 * from the master ENCRYPTION_KEY environment variable.
 */
export function getDerivedKey(customKey?: string): Buffer {
  let keyString: string;
  try {
    keyString =
      customKey || getServerEnv().ENCRYPTION_KEY || "devorbyx_dev_aes_key_32chars_secure!!";
  } catch {
    keyString = customKey || process.env.ENCRYPTION_KEY || "devorbyx_dev_aes_key_32chars_secure!!";
  }

  return crypto.createHash("sha256").update(keyString, "utf8").digest();
}

/**
 * Encrypts a plaintext string using AES-256-GCM.
 *
 * Output format: `<iv_hex>:<auth_tag_hex>:<ciphertext_hex>`
 *
 * @param text - Plaintext string to encrypt (e.g., API key, SIEM auth token)
 * @param customKey - Optional custom master key (useful for test isolation)
 * @returns Serialized encrypted payload string
 */
export function encrypt(text: string, customKey?: string): string {
  if (!text) {
    return "";
  }

  const key = getDerivedKey(customKey);
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  const encryptedBuffer = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);

  const authTag = cipher.getAuthTag();

  return `${iv.toString("hex")}:${authTag.toString("hex")}:${encryptedBuffer.toString("hex")}`;
}

/**
 * Decrypts an AES-256-GCM serialized payload string.
 *
 * Expected format: `<iv_hex>:<auth_tag_hex>:<ciphertext_hex>`
 *
 * @param hash - Serialized encrypted payload string
 * @param customKey - Optional custom master key (useful for test isolation)
 * @returns Decrypted original plaintext string
 */
export function decrypt(hash: string, customKey?: string): string {
  if (!hash) {
    return "";
  }

  const parts = hash.split(":");
  if (parts.length !== 3) {
    throw new Error(
      "Invalid encrypted payload format. Expected '<iv_hex>:<auth_tag_hex>:<ciphertext_hex>'."
    );
  }

  const [ivHex, tagHex, ciphertextHex] = parts;
  if (!ivHex || !tagHex || ciphertextHex === undefined) {
    throw new Error("Encrypted payload contains empty components.");
  }

  const key = getDerivedKey(customKey);
  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(tagHex, "hex");
  const ciphertext = Buffer.from(ciphertextHex, "hex");

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const decryptedBuffer = Buffer.concat([decipher.update(ciphertext), decipher.final()]);

  return decryptedBuffer.toString("utf8");
}
