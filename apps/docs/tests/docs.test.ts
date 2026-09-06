import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { validateDocs } from "../scripts/check-links";

const DOCS_DIR = resolve(import.meta.dir, "..");

describe("DevOrbit Documentation Suite (Task 179)", () => {
  it("Configuration files exist with DevOrbit branding", () => {
    const mintPath = join(DOCS_DIR, "mint.json");
    const docsPath = join(DOCS_DIR, "docs.json");

    expect(existsSync(mintPath)).toBe(true);
    expect(existsSync(docsPath)).toBe(true);

    const mint = JSON.parse(readFileSync(mintPath, "utf-8"));
    expect(mint.name).toBe("DevOrbit");
    expect(mint.colors?.primary).toBe("#4D85FF");
    expect(mint.colors?.light).toBe("#70A3FF");
    expect(mint.colors?.dark).toBe("#2E62D9");
    expect(mint.logo?.dark).toBe("/logo/dark.svg");
    expect(mint.logo?.light).toBe("/logo/light.svg");
    expect(mint.favicon).toBe("/favicon.svg");

    // Check assets on disk
    expect(existsSync(join(DOCS_DIR, "logo", "dark.svg"))).toBe(true);
    expect(existsSync(join(DOCS_DIR, "logo", "light.svg"))).toBe(true);
    expect(existsSync(join(DOCS_DIR, "favicon.svg"))).toBe(true);
  });

  it("Sidebar navigation structure contains all required sections and pages", () => {
    const mint = JSON.parse(readFileSync(join(DOCS_DIR, "mint.json"), "utf-8"));
    const groups: { group: string; pages: string[] }[] = mint.navigation;

    const groupNames = groups.map((g) => g.group);
    expect(groupNames).toContain("Getting Started");
    expect(groupNames).toContain("Core Concepts");
    expect(groupNames).toContain("Configuration");
    expect(groupNames).toContain("Integrations");
    expect(groupNames).toContain("Security & Billing");

    const gettingStarted = groups.find((g) => g.group === "Getting Started");
    expect(gettingStarted?.pages).toContain("docs/index");
    expect(gettingStarted?.pages).toContain("docs/quickstart");
    expect(gettingStarted?.pages).toContain("docs/github-app");

    const coreConcepts = groups.find((g) => g.group === "Core Concepts");
    expect(coreConcepts?.pages).toContain("docs/sandboxes");
    expect(coreConcepts?.pages).toContain("docs/gate-approvals");
    expect(coreConcepts?.pages).toContain("docs/ephemeral-brain");

    const configuration = groups.find((g) => g.group === "Configuration");
    expect(configuration?.pages).toContain("docs/devorbit-yml");

    const integrations = groups.find((g) => g.group === "Integrations");
    expect(integrations?.pages).toContain("docs/slack-chatops");
    expect(integrations?.pages).toContain("docs/webhooks");

    const security = groups.find((g) => g.group === "Security & Billing");
    expect(security?.pages).toContain("docs/byok");
    expect(security?.pages).toContain("docs/data-retention");
    expect(security?.pages).toContain("docs/rbac");
  });

  it("Landing page (index.mdx) contains overview and architecture workflow", () => {
    const indexPath = join(DOCS_DIR, "docs", "index.mdx");
    expect(existsSync(indexPath)).toBe(true);

    const content = readFileSync(indexPath, "utf-8");
    expect(content).toContain("DevOrbit Documentation");
    expect(content).toContain("High-Level Architecture");
    expect(content).toContain("GitHub Issue");
    expect(content).toContain("AI Sandbox");
    expect(content).toContain("Slack Approval");
    expect(content).toContain("Pull Request");
    expect(content).toContain("/images/architecture.svg");

    // Architecture diagram file exists
    expect(existsSync(join(DOCS_DIR, "images", "architecture.svg"))).toBe(true);
  });

  it("All internal links across MDX documentation resolve successfully (Zero Broken Links)", () => {
    const result = validateDocs(DOCS_DIR);
    expect(result.success).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.checkedLinks).toBeGreaterThan(20);
    expect(result.totalPages).toBeGreaterThanOrEqual(12);
  });

  it("The Broken Link CI Test: deliberately broken relative link causes check to fail", () => {
    const dummyFilePath = join(DOCS_DIR, "docs", "broken-link-test-fixture.mdx");

    try {
      // Inject dummy page with deliberately broken relative link
      writeFileSync(
        dummyFilePath,
        `---
title: "Test Broken Link"
---

# Test

Here is a [bad link](/docs/non-existent-page-test-fixture) that should fail.
`,
        "utf-8"
      );

      const result = validateDocs(DOCS_DIR);
      expect(result.success).toBe(false);
      expect(result.errors.some((e) => e.includes("/docs/non-existent-page-test-fixture"))).toBe(
        true
      );
    } finally {
      if (existsSync(dummyFilePath)) {
        unlinkSync(dummyFilePath);
      }
    }
  });
});
