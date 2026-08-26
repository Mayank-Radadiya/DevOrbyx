import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { WelcomeNameOrgForm } from "../src/components/orgs/welcome-name-org-form";

const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testSlug = "octodev";

describe("Task 44: Marketplace New-Org Naming Prompt (Welcome Page)", () => {
  it("renders a prefilled organization name input", () => {
    const html = renderToString(
      React.createElement(WelcomeNameOrgForm, {
        orgId: testOrgId,
        orgSlug: testSlug,
        initialName: "octodev's Org",
      })
    );

    expect(html).toContain('id="org-name"');
    expect(html).toContain('value="octodev');
  });

  it("prompts the user to name their new organization", () => {
    const html = renderToString(
      React.createElement(WelcomeNameOrgForm, {
        orgId: testOrgId,
        orgSlug: testSlug,
        initialName: "octodev's Org",
      })
    );

    expect(html.toLowerCase()).toContain("name your organization");
  });

  it("provides a skip path that continues to the repository connection flow", () => {
    const html = renderToString(
      React.createElement(WelcomeNameOrgForm, {
        orgId: testOrgId,
        orgSlug: testSlug,
        initialName: "octodev's Org",
      })
    );

    expect(html).toContain(`/dashboard/${testSlug}/repos/connect`);
  });

  it("disables renaming for non-maintainer members but keeps continue flow", () => {
    const html = renderToString(
      React.createElement(WelcomeNameOrgForm, {
        orgId: testOrgId,
        orgSlug: testSlug,
        initialName: "octodev's Org",
        canManage: false,
      })
    );

    expect(html).toContain("disabled");
    expect(html).toContain(`/dashboard/${testSlug}/repos/connect`);
  });
});
