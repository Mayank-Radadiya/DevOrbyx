import { describe, expect, it } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import { ViolationDetailContent } from "../src/components/security/violation-detail-sheet";
import type { GuardrailViolationLog } from "../src/lib/security";

const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testRepoId = "c1111111-1111-1111-1111-111111111111";

const baseViolation: GuardrailViolationLog = {
  id: "viol-123",
  orgId: testOrgId,
  repoId: testRepoId,
  repoName: "devorbyx/core",
  guardrailId: "guard-1",
  guardrailName: "Zero Direct DB Mutations",
  severity: "critical",
  message: "Direct schema mutations without reversible down migration scripts are blocked.",
  filePath: "src/db/migrate.ts",
  lineNumber: 15,
  codeSnippet: "db.execute('DROP TABLE users')",
  prNumber: 42,
  prUrl: "https://github.com/devorbyx/core/pull/42",
  createdAt: new Date().toISOString(),
};

describe("Task 115: Security Insights Fix with AI Integration", () => {
  it("renders Fix with AI button when no remediation task exists for that violation", () => {
    const html = renderToString(
      React.createElement(ViolationDetailContent, {
        violation: baseViolation,
        orgSlug: "acme-corp",
      })
    );

    expect(html).toContain("Fix with AI");
    expect(html).toContain('data-testid="fix-with-ai-btn-viol-123"');
  });

  it("renders In Progress banner with link to dashboard when remediation task is generating", () => {
    const violationWithTask: GuardrailViolationLog = {
      ...baseViolation,
      remediationTask: {
        id: "task-999",
        status: "generating",
        prUrl: null,
      },
    };

    const html = renderToString(
      React.createElement(ViolationDetailContent, {
        violation: violationWithTask,
        orgSlug: "acme-corp",
      })
    );

    expect(html).toContain("AI Auto-Remediation In Progress");
    expect(html).toContain("Track on Remediations Dashboard");
    expect(html).toContain(`/dashboard/acme-corp/repos/${testRepoId}/remediations`);
  });

  it("renders committed banner with View Fix PR button when remediation task is committed", () => {
    const violationWithCommittedTask: GuardrailViolationLog = {
      ...baseViolation,
      remediationTask: {
        id: "task-999",
        status: "committed",
        prUrl: "https://github.com/devorbyx/core/pull/888",
        prNumber: 888,
      },
    };

    const html = renderToString(
      React.createElement(ViolationDetailContent, {
        violation: violationWithCommittedTask,
        orgSlug: "acme-corp",
      })
    );

    expect(html).toContain("Fix Committed via Pull Request");
    expect(html).toContain("View Fix PR");
    expect(html).toContain("https://github.com/devorbyx/core/pull/888");
  });
});
