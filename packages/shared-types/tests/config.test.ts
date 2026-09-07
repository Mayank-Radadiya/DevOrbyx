import { describe, expect, it } from "bun:test";
import {
  blastRadiusConfigSchema,
  devorbitConfigSchema,
  modelConfigSchema,
  testingConfigSchema,
  type DevOrbitConfig,
} from "../src";

describe("@devorbyx/shared-types - .devorbit.yml config validation suite", () => {
  it("exports valid Zod schemas and sub-schemas", () => {
    expect(devorbitConfigSchema).toBeDefined();
    expect(blastRadiusConfigSchema).toBeDefined();
    expect(testingConfigSchema).toBeDefined();
    expect(modelConfigSchema).toBeDefined();
  });

  it("validates a fully populated configuration payload", () => {
    const fullConfig = {
      no_go_zones: [
        "packages/db/migrations/*",
        ".env*",
        "infra/vault/**",
        "apps/api/app/core/security.py",
      ],
      blast_radius: {
        max_files: 15,
        max_lines: 800,
      },
      testing: {
        test_command: "bun test",
        lint_command: "bun run lint",
      },
      style_guide_paths: ["docs/styleguide.md", "docs/architecture-rules.md"],
      model: {
        provider: "anthropic",
        name: "claude-3-7-sonnet",
      },
    };

    const parsed: DevOrbitConfig = devorbitConfigSchema.parse(fullConfig);
    expect(parsed.no_go_zones).toEqual(fullConfig.no_go_zones);
    expect(parsed.blast_radius.max_files).toBe(15);
    expect(parsed.blast_radius.max_lines).toBe(800);
    expect(parsed.testing.test_command).toBe("bun test");
    expect(parsed.testing.lint_command).toBe("bun run lint");
    expect(parsed.style_guide_paths).toEqual(fullConfig.style_guide_paths);
    expect(parsed.model?.provider).toBe("anthropic");
    expect(parsed.model?.name).toBe("claude-3-7-sonnet");
  });

  it("handles partial configurations with missing test_command gracefully", () => {
    const partialConfig = {
      testing: {
        lint_command: "npm run lint",
      },
    };

    const parsed = devorbitConfigSchema.parse(partialConfig);
    expect(parsed.testing.lint_command).toBe("npm run lint");
    expect(parsed.testing.test_command).toBeUndefined();
    expect(parsed.blast_radius.max_files).toBe(10);
    expect(parsed.blast_radius.max_lines).toBe(500);
    expect(parsed.no_go_zones).toEqual([]);
    expect(parsed.style_guide_paths).toEqual([]);
    expect(parsed.model).toBeUndefined();
  });

  it("populates sensible defaults for completely empty payload, null, and undefined", () => {
    const fromEmpty = devorbitConfigSchema.parse({});
    expect(fromEmpty.no_go_zones).toEqual([]);
    expect(fromEmpty.blast_radius).toEqual({ max_files: 10, max_lines: 500 });
    expect(fromEmpty.testing).toEqual({});
    expect(fromEmpty.style_guide_paths).toEqual([]);
    expect(fromEmpty.model).toBeUndefined();

    const fromNull = devorbitConfigSchema.parse(null);
    expect(fromNull).toEqual(fromEmpty);

    const fromUndefined = devorbitConfigSchema.parse(undefined);
    expect(fromUndefined).toEqual(fromEmpty);
  });

  it("handles explicit null fields inside config by falling back to defaults", () => {
    const nullFieldsPayload = {
      no_go_zones: null,
      blast_radius: null,
      testing: null,
      style_guide_paths: null,
    };

    const parsed = devorbitConfigSchema.parse(nullFieldsPayload);
    expect(parsed.no_go_zones).toEqual([]);
    expect(parsed.blast_radius).toEqual({ max_files: 10, max_lines: 500 });
    expect(parsed.testing).toEqual({});
    expect(parsed.style_guide_paths).toEqual([]);
    expect(parsed.model).toBeUndefined();
  });

  it("strictly rejects unknown top-level keys", () => {
    expect(() => {
      devorbitConfigSchema.parse({
        unknown_property: "disallowed",
      });
    }).toThrow();

    expect(() => {
      devorbitConfigSchema.parse({
        security_level: "high",
      });
    }).toThrow();
  });

  it("strictly rejects unknown nested keys in blast_radius, testing, and model", () => {
    expect(() => {
      devorbitConfigSchema.parse({
        blast_radius: {
          max_files: 5,
          max_lines: 200,
          unauthorized_key: true,
        },
      });
    }).toThrow();

    expect(() => {
      devorbitConfigSchema.parse({
        testing: {
          test_command: "bun test",
          extra_runner: "pytest",
        },
      });
    }).toThrow();

    expect(() => {
      devorbitConfigSchema.parse({
        model: {
          provider: "openai",
          name: "gpt-4o",
          temperature: 0.7,
        },
      });
    }).toThrow();
  });

  it("rejects invalid types for blast_radius properties", () => {
    // String instead of integer
    expect(() => {
      devorbitConfigSchema.parse({
        blast_radius: {
          max_files: "ten",
        },
      });
    }).toThrow();

    // Floating point number instead of integer
    expect(() => {
      devorbitConfigSchema.parse({
        blast_radius: {
          max_files: 10.5,
        },
      });
    }).toThrow();

    // Negative integer
    expect(() => {
      devorbitConfigSchema.parse({
        blast_radius: {
          max_files: -5,
        },
      });
    }).toThrow();

    // Zero
    expect(() => {
      devorbitConfigSchema.parse({
        blast_radius: {
          max_lines: 0,
        },
      });
    }).toThrow();
  });

  it("rejects invalid types for no_go_zones and style_guide_paths", () => {
    expect(() => {
      devorbitConfigSchema.parse({
        no_go_zones: "packages/db/*", // not an array
      });
    }).toThrow();

    expect(() => {
      devorbitConfigSchema.parse({
        no_go_zones: [123], // not a string array
      });
    }).toThrow();

    expect(() => {
      devorbitConfigSchema.parse({
        style_guide_paths: 123, // not an array
      });
    }).toThrow();
  });

  it("rejects invalid model configuration", () => {
    // Missing required name when model object is supplied
    expect(() => {
      devorbitConfigSchema.parse({
        model: {
          provider: "anthropic",
        },
      });
    }).toThrow();

    // Empty provider string
    expect(() => {
      devorbitConfigSchema.parse({
        model: {
          provider: "",
          name: "gpt-4o",
        },
      });
    }).toThrow();
  });

  it("handles auto_request_clarification opt-in and defaults to false (Task 199)", () => {
    // Default when omitted
    const defaultParsed = devorbitConfigSchema.parse({});
    expect(defaultParsed.auto_request_clarification).toBe(false);

    // Default when explicitly null or undefined
    const nullParsed = devorbitConfigSchema.parse({ auto_request_clarification: null });
    expect(nullParsed.auto_request_clarification).toBe(false);

    // Explicit opt-in true
    const optedIn = devorbitConfigSchema.parse({ auto_request_clarification: true });
    expect(optedIn.auto_request_clarification).toBe(true);

    // Explicit opt-out false
    const optedOut = devorbitConfigSchema.parse({ auto_request_clarification: false });
    expect(optedOut.auto_request_clarification).toBe(false);

    // Rejects invalid types
    expect(() => {
      devorbitConfigSchema.parse({
        auto_request_clarification: "true", // string not allowed
      });
    }).toThrow();

    expect(() => {
      devorbitConfigSchema.parse({
        auto_request_clarification: 1, // number not allowed
      });
    }).toThrow();
  });
});
