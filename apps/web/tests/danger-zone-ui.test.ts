import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { DangerZone } from "../src/components/settings/danger-zone";

describe("DangerZone UI Component (Task 182)", () => {
  function text(html: string) {
    return html.replace(/<!--.*?-->/g, "");
  }

  it("strictly renders null for non-owner roles (maintainer, contributor, viewer)", () => {
    const nonOwnerRoles = ["maintainer", "contributor", "viewer", "guest", "admin"];
    for (const role of nonOwnerRoles) {
      const html = renderToString(
        React.createElement(DangerZone, {
          orgId: "org-test-123",
          orgSlug: "acme-corp",
          currentUserRole: role,
        })
      );
      expect(html).toBe("");
    }
  });

  it("renders Danger Zone card for owner role", () => {
    const html = renderToString(
      React.createElement(DangerZone, {
        orgId: "org-test-123",
        orgSlug: "acme-corp",
        currentUserRole: "owner",
      })
    );
    expect(html).not.toBe("");
    expect(text(html)).toContain("Danger Zone");
    expect(text(html)).toContain("Delete Organization");
    expect(text(html)).toContain(
      "Permanently delete this organization, code embeddings, agent run history, Slack integrations, and active billing subscriptions."
    );
    expect(text(html)).toContain("automated GDPR/CCPA right-to-be-forgotten erasure");
  });
});
