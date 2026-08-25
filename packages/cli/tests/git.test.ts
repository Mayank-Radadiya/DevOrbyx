import { describe, expect, it } from "bun:test";
import { findSecrets } from "../src/utils/secrets.js";
import { parseDiff, preparePayload } from "../src/utils/git.js";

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

const DIFF = [
  "diff --git a/app.ts b/app.ts",
  "index 111..222 100644",
  "--- a/app.ts",
  "+++ b/app.ts",
  "+const a = 1;",
  "diff --git a/.env b/.env",
  "--- a/.env",
  "+++ b/.env",
  "+SECRET_KEY=whatever",
  "diff --git a/pkg-lock.json b/pkg-lock.json",
  "--- a/pkg-lock.json",
  "+++ b/pkg-lock.json",
  "+{}",
  "diff --git a/data.bin b/data.bin",
  "--- a/data.bin",
  "+++ b/data.bin",
  "Binary files a/data.bin and b/data.bin differ",
  "diff --git a/logo.png b/logo.png",
  "Binary files a/logo.png and b/logo.png differ",
].join("\n");

describe("parseDiff", () => {
  it("splits into per-file entries", () => {
    const files = parseDiff(DIFF);
    expect(files.map((f) => f.path)).toEqual([
      "app.ts",
      ".env",
      "pkg-lock.json",
      "data.bin",
      "logo.png",
    ]);
  });
});

describe("preparePayload", () => {
  it("filters .env, lockfiles, binaries; keeps clean code", () => {
    const { files, skippedFiles } = preparePayload(parseDiff(DIFF));
    expect(files.map((f) => f.path)).toEqual(["app.ts"]);
    expect(skippedFiles.map((s) => s.path)).toEqual([
      ".env",
      "pkg-lock.json",
      "data.bin",
      "logo.png",
    ]);
    expect(skippedFiles.find((s) => s.path === "data.bin")?.reason).toEqual(["binary"]);
  });

  it("drops case-variant .env and lockfile paths", () => {
    const cased = parseDiff(
      [
        "diff --git a/.ENV b/.ENV",
        "--- a/.ENV",
        "+++ b/.ENV",
        "+SECRET_KEY=whatever",
        "diff --git a/config/.Env.local b/config/.Env.local",
        "--- a/config/.Env.local",
        "+++ b/config/.Env.local",
        "+TOKEN=whatever",
        "diff --git a/PACKAGE-LOCK.JSON b/PACKAGE-LOCK.JSON",
        "--- a/PACKAGE-LOCK.JSON",
        "+++ b/PACKAGE-LOCK.JSON",
        "+{}",
      ].join("\n")
    );
    const { files, skippedFiles } = preparePayload(cased);
    expect(files).toHaveLength(0);
    expect(skippedFiles.map((s) => s.path)).toEqual([
      ".ENV",
      "config/.Env.local",
      "PACKAGE-LOCK.JSON",
    ]);
  });

  it("drops files whose added lines contain secrets", () => {
    const leaky = parseDiff(
      "diff --git a/k.ts b/k.ts\n--- a/k.ts\n+++ b/k.ts\n+const tok = 'ghp_AbcDefGhiJklmnopqr12345';"
    );
    const { files, skippedFiles } = preparePayload(leaky);
    expect(files).toHaveLength(0);
    expect(skippedFiles[0].reason.join()).toContain("possible secret");
  });

  it("marks truncation past total budget", () => {
    const big = Array.from({ length: 3 }, (_, i) => ({
      path: `f${i}.ts`,
      patch: "+" + "x".repeat(600_000),
    }));
    const { files, truncated } = preparePayload(big as any, { maxTotalChars: 1_000_000 });
    expect(files.length).toBeLessThan(3);
    expect(truncated).toBe(true);
  });

  it("marks truncation via total budget when per-file cap is raised", () => {
    const big = Array.from({ length: 3 }, (_, i) => ({
      path: `g${i}.ts`,
      patch: "+" + "x".repeat(600_000),
    }));
    const { files, truncated } = preparePayload(big as any, {
      maxFileChars: 700_000,
      maxTotalChars: 1_000_000,
    });
    expect(files.length).toBeLessThan(3);
    expect(truncated).toBe(true);
  });
});
