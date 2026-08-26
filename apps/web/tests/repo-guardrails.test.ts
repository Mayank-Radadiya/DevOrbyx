import { describe, expect, it } from "bun:test";
import {
  createNoGoZoneSchema,
  isValidGlobPattern,
  upsertBlastRadiusSchema,
} from "../src/lib/validations/repo-guardrails";

describe("isValidGlobPattern", () => {
  it("accepts common valid globs", () => {
    expect(isValidGlobPattern("*.ts")).toBe(true);
    expect(isValidGlobPattern("src/**/*.test.ts")).toBe(true);
    expect(isValidGlobPattern("{a,b}.py")).toBe(true);
    expect(isValidGlobPattern("infra/migrations/**")).toBe(true);
    expect(isValidGlobPattern("packages/[a-z]*/index.js")).toBe(true);
  });

  it("rejects unbalanced groups", () => {
    expect(isValidGlobPattern("src/[(")).toBe(false);
    expect(isValidGlobPattern("{a,b")).toBe(false);
    expect(isValidGlobPattern("x].ts")).toBe(false);
  });

  it("rejects empty alternatives", () => {
    expect(isValidGlobPattern("{,b}.py")).toBe(false);
    expect(isValidGlobPattern("{}.py")).toBe(false);
    expect(isValidGlobPattern("[,a]")).toBe(false);
  });

  it("rejects double slashes and overlong patterns", () => {
    expect(isValidGlobPattern("src//nested")).toBe(false);
    expect(isValidGlobPattern("a".repeat(501))).toBe(false);
  });
});

describe("createNoGoZoneSchema", () => {
  it("accepts a pattern with optional reason", () => {
    const parsed = createNoGoZoneSchema.parse({
      filePattern: "infra/**",
      reason: "migrations are human-only",
    });
    expect(parsed.filePattern).toBe("infra/**");
    expect(parsed.reason).toBe("migrations are human-only");
  });

  it("rejects an invalid glob", () => {
    expect(createNoGoZoneSchema.safeParse({ filePattern: "src/[(" }).success).toBe(false);
  });
});

describe("upsertBlastRadiusSchema", () => {
  it("accepts when at least one limit is set", () => {
    expect(
      upsertBlastRadiusSchema.safeParse({ maxFilesChanged: 10, maxLinesChanged: null }).success
    ).toBe(true);
    expect(
      upsertBlastRadiusSchema.safeParse({ maxFilesChanged: null, maxLinesChanged: 5000 }).success
    ).toBe(true);
  });

  it("accepts both limits null (clears all caps — matches Clear action in UI)", () => {
    const parsed = upsertBlastRadiusSchema.safeParse({
      maxFilesChanged: null,
      maxLinesChanged: null,
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects non-integer or out-of-range limits", () => {
    expect(upsertBlastRadiusSchema.safeParse({ maxFilesChanged: 0 }).success).toBe(false);
    expect(upsertBlastRadiusSchema.safeParse({ maxFilesChanged: 10001 }).success).toBe(false);
    expect(upsertBlastRadiusSchema.safeParse({ maxLinesChanged: 1.5 }).success).toBe(false);
    expect(upsertBlastRadiusSchema.safeParse({ maxLinesChanged: 1000001 }).success).toBe(false);
    expect(upsertBlastRadiusSchema.safeParse({ maxFilesChanged: "10" }).success).toBe(false);
  });
});
