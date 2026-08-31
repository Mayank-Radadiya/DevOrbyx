import { describe, expect, it } from "bun:test";
import { load } from "js-yaml";
import { mergeDevOrbitConfigs } from "../src/lib/github/config-pr";

describe("YAML Configuration Merge Utility (Task 141)", () => {
  it("The YAML Merge Test: preserves original no_go_zones while updating blast_radius.max_files", () => {
    const existingYaml = `
no_go_zones:
  - "src/auth.ts"
  - "infra/secrets.json"
blast_radius:
  max_files: 5
  max_lines: 200
testing:
  test_command: "bun test"
`;

    const incoming = {
      blast_radius: {
        max_files: 25,
      },
    };

    const outputYaml = mergeDevOrbitConfigs(existingYaml, incoming);
    const parsed = load(outputYaml) as any;

    expect(parsed.no_go_zones).toEqual(["src/auth.ts", "infra/secrets.json"]);
    expect(parsed.blast_radius.max_files).toBe(25);
    expect(parsed.blast_radius.max_lines).toBe(200);
    expect(parsed.testing.test_command).toBe("bun test");
  });

  it("handles missing/empty existing YAML gracefully by producing a clean new YAML document", () => {
    const incoming = {
      no_go_zones: ["dist/**"],
      blast_radius: {
        max_files: 10,
        max_lines: 500,
      },
      testing: {
        test_command: "pytest",
        lint_command: "ruff check .",
      },
      model: {
        provider: "anthropic",
        name: "claude-3-7-sonnet",
      },
    };

    const outputYaml = mergeDevOrbitConfigs(null, incoming);
    const parsed = load(outputYaml) as any;

    expect(parsed.no_go_zones).toEqual(["dist/**"]);
    expect(parsed.blast_radius).toEqual({ max_files: 10, max_lines: 500 });
    expect(parsed.testing).toEqual({ test_command: "pytest", lint_command: "ruff check ." });
    expect(parsed.model).toEqual({ provider: "anthropic", name: "claude-3-7-sonnet" });
  });

  it("merges testing commands while preserving other existing sections", () => {
    const existingYaml = `
no_go_zones:
  - "secrets.env"
model:
  provider: "openai"
  name: "gpt-4o"
`;

    const incoming = {
      testing: {
        test_command: "npm test",
        lint_command: "eslint .",
      },
    };

    const outputYaml = mergeDevOrbitConfigs(existingYaml, incoming);
    const parsed = load(outputYaml) as any;

    expect(parsed.no_go_zones).toEqual(["secrets.env"]);
    expect(parsed.model).toEqual({ provider: "openai", name: "gpt-4o" });
    expect(parsed.testing).toEqual({ test_command: "npm test", lint_command: "eslint ." });
  });

  it("does not include null or undefined values in serialized YAML output", () => {
    const existingYaml = `
blast_radius:
  max_files: 10
`;

    const incoming = {
      testing: {
        test_command: undefined,
      },
      model: undefined,
    };

    const outputYaml = mergeDevOrbitConfigs(existingYaml, incoming);
    expect(outputYaml).not.toContain("undefined");
    expect(outputYaml).not.toContain("null");
  });

  it("handles malformed existing YAML by initializing a clean configuration", () => {
    const malformedYaml = "no_go_zones: [unclosed array";
    const incoming = {
      no_go_zones: ["safe/path/**"],
    };

    const outputYaml = mergeDevOrbitConfigs(malformedYaml, incoming);
    const parsed = load(outputYaml) as any;

    expect(parsed.no_go_zones).toEqual(["safe/path/**"]);
  });
});
