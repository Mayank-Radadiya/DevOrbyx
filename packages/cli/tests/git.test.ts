import { describe, expect, it } from "bun:test";
import { findSecrets } from "../src/utils/secrets.js";

describe("findSecrets", () => {
  it.each([
    ["github token", "const t = 'ghp_AbCdEf1234567890AbCdEf';"],
    ["openai key", "key = 'sk-proj-abc123def456ghi789jkl'"],
    ["anthropic key", "'sk-ant-api03-abcdef123456789abcdef'"],
    ["stripe key", "stripe_key = 'sk_live_abcdefghijklmnop'"],
    ["aws access key", "id: AKIAIOSFODNN7EXAMPLE"],
    ["jwt", "auth: eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.SflKxwRJSMeKKF2QT4fwpMeJ"],
    ["hardcoded credential", 'password = "sup3rs3cretvalue"'],
  ])("detects %s", (_label, text) => {
    expect(findSecrets(text).length).toBeGreaterThan(0);
  });

  it("ignores benign code", () => {
    expect(findSecrets("const retries = config.maxRetries ?? 3;")).toEqual([]);
  });
});
