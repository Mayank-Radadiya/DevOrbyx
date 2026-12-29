import { describe, expect, it, spyOn, afterEach } from "bun:test";
import * as navigation from "next/navigation";
import * as React from "react";
import { renderToString } from "react-dom/server";
import DataSettingsPage from "../src/app/dashboard/[slug]/settings/data/page";
import * as auth from "../src/lib/auth";
import * as footprintQueries from "../src/lib/footprint";
import { db } from "../src/db";
import {
  DataRetentionPanel,
  DATA_RETENTION_POLICY_TEXT,
  type DataFootprint,
} from "../src/components/settings/data-retention-panel";

const footprint: DataFootprint = {
  repoCount: 3,
  embeddingRows: 1000,
  codeEmbeddingRows: 500,
  totalEmbeddingRows: 1500,
  eventLogRows: 200,
  storageBytes: 3276800,
  storageMB: 3.13,
};

const zeroFootprint: DataFootprint = {
  repoCount: 0,
  embeddingRows: 0,
  codeEmbeddingRows: 0,
  totalEmbeddingRows: 0,
  eventLogRows: 0,
  storageBytes: 0,
  storageMB: 0,
};

describe("DataRetentionPanel RBAC (Task 149)", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  /** SSR inserts <!-- --> between JSX text chunks; strip for text assertions. */
  function text(html: string) {
    return html.replace(/<!--.*?-->/g, "");
  }

  function mockRouter() {
    activeSpies.push(
      spyOn(navigation, "useRouter").mockReturnValue({
        push: () => {},
        refresh: () => {},
        back: () => {},
        forward: () => {},
        replace: () => {},
        prefetch: () => {},
      } as unknown as ReturnType<typeof navigation.useRouter>)
    );
  }

  it("renders data and retention inside the workspace content after authorization", async () => {
    mockRouter();
    activeSpies.push(
      spyOn(auth.auth.api, "getSession").mockResolvedValue({
        user: { id: "user-1" },
      } as Awaited<ReturnType<typeof auth.auth.api.getSession>>),
      spyOn(footprintQueries, "getOrgFootprint").mockResolvedValue(footprint)
    );
    const org = { id: "org-1", name: "Acme", slug: "acme-corp" };
    const select = {
      from: () => select,
      where: () => select,
      limit: async () => [org],
    };
    activeSpies.push(
      spyOn(db, "select")
        .mockReturnValueOnce(select as unknown as ReturnType<typeof db.select>)
        .mockReturnValueOnce({
          ...select,
          from: () => ({ where: () => ({ limit: async () => [{ role: "maintainer" }] }) }),
        } as unknown as ReturnType<typeof db.select>)
    );

    const html = renderToString(
      await DataSettingsPage({ params: Promise.resolve({ slug: org.slug }) })
    );
    expect(html).not.toMatch(/<main[ >]/);
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).toContain(">Data &amp; Retention</h1>");
    expect(html).toContain('<nav aria-label="Breadcrumb">');
    expect(html).toContain('aria-labelledby="data-footprint"');
    expect(text(html)).toContain("3 repos indexed");
    expect(html).not.toContain("Delete all data");
  });

  it("renders policy text and footprint for all settings viewers", () => {
    mockRouter();
    const html = renderToString(
      React.createElement(DataRetentionPanel, {
        orgId: "org-1",
        orgSlug: "acme-corp",
        currentUserRole: "maintainer",
        initialFootprint: footprint,
      })
    );
    expect(html).toContain(DATA_RETENTION_POLICY_TEXT);
    expect(text(html)).toContain("3 repos indexed");
    expect(text(html)).toContain("3.13 MB used");
  });

  it("hides the destructive button for maintainers", () => {
    mockRouter();
    const html = renderToString(
      React.createElement(DataRetentionPanel, {
        orgId: "org-1",
        orgSlug: "acme-corp",
        currentUserRole: "maintainer",
        initialFootprint: footprint,
      })
    );
    expect(html).not.toContain("Delete all data");
  });

  it("hides the destructive button for contributors and viewers", () => {
    mockRouter();
    for (const role of ["contributor", "viewer"] as const) {
      const html = renderToString(
        React.createElement(DataRetentionPanel, {
          orgId: "org-1",
          orgSlug: "acme-corp",
          currentUserRole: role,
          initialFootprint: footprint,
        })
      );
      expect(html).not.toContain("Delete all data");
    }
  });

  it("shows the destructive button and danger zone for owners", () => {
    mockRouter();
    const html = renderToString(
      React.createElement(DataRetentionPanel, {
        orgId: "org-1",
        orgSlug: "acme-corp",
        currentUserRole: "owner",
        initialFootprint: footprint,
        defaultDialogOpen: true,
      })
    );
    expect(html).toContain("Delete all data");
    expect(html).toContain("Danger zone");
    expect(html).toContain('data-slot="alert-dialog-trigger"');
    expect(html).toContain("focus-visible:ring-ring");
    // Danger-zone copy states irreversibility; the slug-gated dialog itself
    // mounts client-side via Radix Portal (not SSR-visible) — verified manually.
    expect(text(html)).toContain("This cannot be undone.");
  });

  it("handles zero-data footprint gracefully", () => {
    mockRouter();
    const html = renderToString(
      React.createElement(DataRetentionPanel, {
        orgId: "org-1",
        orgSlug: "acme-corp",
        currentUserRole: "owner",
        initialFootprint: zeroFootprint,
      })
    );
    expect(text(html)).toContain("0 repos indexed");
    expect(text(html)).toContain("0 MB used");
    expect(html).toContain("Usage will appear here after repositories are indexed.");
  });
});
