import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { devorbitConfigSchema } from "../src";

const REFERENCE_MD = join(
  import.meta.dir,
  "..",
  "..",
  "..",
  "docs",
  "configuration",
  "reference.md"
);

function extractParityExample(markdown: string): string {
  const fences = [...markdown.matchAll(/```yaml\n([\s\S]*?)```/g)].map((m) => m[1]);
  const example = fences.find((f) => f.includes("parity-example"));
  if (!example) throw new Error("parity-example YAML fence not found in reference.md");
  return example;
}

describe("@devorbyx/shared-types - docs/schema parity (Task 180)", () => {
  it("validates the reference.md copy-pasteable example against devorbitConfigSchema", () => {
    const markdown = readFileSync(REFERENCE_MD, "utf-8");
    const parsed = devorbitConfigSchema.parse(Bun.YAML.parse(extractParityExample(markdown)));
    expect(parsed.no_go_zones.length).toBeGreaterThan(0);
    expect(parsed.blast_radius.max_files).toBe(10);
    expect(parsed.blast_radius.max_lines).toBe(500);
    expect(parsed.testing.test_command).toBe("bun test");
    expect(parsed.testing.lint_command).toBe("bun run lint");
    expect(parsed.style_guide_paths.length).toBeGreaterThan(0);
    expect(parsed.model?.provider).toBe("anthropic");
    expect(parsed.model?.name).toBe("claude-3-5-sonnet");
  });
});
