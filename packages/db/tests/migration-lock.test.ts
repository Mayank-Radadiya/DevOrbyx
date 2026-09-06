import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { runMigrations } from "../src/migrate";

describe("Task 185: Database Migration Pipeline Lock", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("blocks runMigrations from executing on application boot in production", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.CI;
    delete process.env.CI_MIGRATION_RUNNER;
    delete process.env.MIGRATION_RUNNER;

    // Simulate calling runMigrations from an app server boot process without target URL
    await expect(runMigrations()).rejects.toThrow(
      "Application boot migrations are strictly forbidden in production"
    );
  });

  it("rejects running migrations against localhost in production mode", async () => {
    process.env.NODE_ENV = "production";
    process.env.CI_MIGRATION_RUNNER = "true";

    await expect(runMigrations("postgresql://user:pass@localhost:5432/devorbyx")).rejects.toThrow(
      "Cannot run production migrations against localhost"
    );
  });
});
