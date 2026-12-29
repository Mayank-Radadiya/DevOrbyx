import { describe, expect, it, spyOn, afterEach } from "bun:test";
import * as React from "react";
import * as aiReact from "ai/react";
import { renderToString } from "react-dom/server";
import { Skeleton } from "../src/components/ui/skeleton";
import { ActivitySkeleton } from "../src/components/activity/activity-skeleton";
import { TableSkeleton } from "../src/components/settings/table-skeleton";
import DashboardLoading from "../src/app/dashboard/[slug]/loading";
import ActivityLoading from "../src/app/dashboard/[slug]/activity/loading";
import { RepoChatView } from "../src/components/repos/repo-chat-view";
import { OrgOverviewMetrics } from "../src/components/dashboard/org-overview-metrics";

function render(element: React.ReactElement): string {
  return renderToString(element);
}

describe("Task 86: Suspense boundaries & loading skeletons", () => {
  const activeSpies: Array<ReturnType<typeof spyOn>> = [];
  afterEach(() => {
    while (activeSpies.length) {
      activeSpies.pop()?.mockRestore();
    }
  });

  describe("Skeleton primitive", () => {
    it("renders a theme-aware pulsing placeholder", () => {
      const html = render(React.createElement(Skeleton));
      expect(html).toContain("animate-pulse");
      expect(html).toContain("bg-muted");
      expect(html).toContain('data-slot="skeleton"');
    });
  });

  describe("Dashboard overview skeleton", () => {
    it("uses the same responsive grid and card heights as the six metrics", () => {
      const html = render(React.createElement(DashboardLoading));
      const metrics = render(React.createElement(OrgOverviewMetrics, { summary: {} }));

      for (const markup of [html, metrics]) {
        expect(markup).toContain("grid-cols-2 gap-3 lg:grid-cols-3 lg:gap-4");
        expect(markup.match(/min-h-28/g)).toHaveLength(6);
      }
      expect(html.match(/motion-reduce:animate-none/g)).toHaveLength(19);
      expect(html).toContain('role="status"');
      expect(html).toContain("Loading workspace overview");
      expect(html.match(/<h1\b/g)).toHaveLength(1);
      expect(html).not.toMatch(/<main\b/);
    });
  });

  describe("Activity feed skeleton", () => {
    it("announces the six static ledger rows once", () => {
      const html = render(React.createElement(ActivitySkeleton));
      expect(html.match(/role="status"/g)).toHaveLength(1);
      expect(html).toContain('role="status" class="sr-only">Loading activity</p>');
      expect(html).toContain('aria-hidden="true"');
      expect(html).toContain("[&amp;_[data-slot=skeleton]]:animate-none");
      expect(html).not.toContain("animate-shimmer");
      expect(html.match(/size-8 shrink-0/g)).toHaveLength(6);
      expect(html.match(/data-slot="skeleton"/g)).toHaveLength(36);
    });

    it("supports a custom row count", () => {
      const html = render(React.createElement(ActivitySkeleton, { rows: 2 }));
      expect(html.match(/size-8 shrink-0/g)).toHaveLength(2);
      expect(html.match(/data-slot="skeleton"/g)).toHaveLength(12);
    });
  });

  describe("Activity route loading.tsx", () => {
    it("reserves the activity header, filters, and ledger at the loaded width", () => {
      const html = render(React.createElement(ActivityLoading));
      expect(html).toContain("max-w-6xl");
      expect(html).toContain("sm:grid-cols-[minmax(0,16rem)_minmax(0,12rem)]");
      expect(html).toContain('role="status" class="sr-only">Loading activity</p>');
      expect(html).toContain("[&amp;_[data-slot=skeleton]]:animate-none");
      expect(html).not.toContain("animate-shimmer");
    });
  });

  describe("TableSkeleton", () => {
    it("renders a fake header and five rows by default", () => {
      const html = render(React.createElement(TableSkeleton, { columns: 5 }));
      expect(html).toContain("<table");
      expect(html).toContain("<th");
      expect(html).toContain('role="status" class="sr-only">Loading table</p>');
      expect(html).toContain('aria-hidden="true"');
      expect(html).toContain("[&amp;_[data-slot=skeleton]]:animate-none");
      expect((html.match(/<tr/g) ?? []).length).toBe(6); // header + 5 body rows
      // 5 header cells + 5 rows x 5 columns of body cells
      expect((html.match(/data-slot="skeleton"/g) ?? []).length).toBe(30);
    });

    it("honors the column count for narrower tables", () => {
      const html = render(React.createElement(TableSkeleton, { columns: 4, rows: 2 }));
      expect((html.match(/<th /g) ?? []).length).toBe(4);
      expect((html.match(/data-slot="skeleton"/g) ?? []).length).toBe(4 + 2 * 4);
    });
  });

  describe("Project Brain boot state", () => {
    function mockUseChat(overrides: Record<string, unknown>) {
      const spy = spyOn(aiReact, "useChat").mockReturnValue({
        messages: [],
        input: "",
        handleInputChange: () => {},
        handleSubmit: () => {},
        isLoading: false,
        error: undefined,
        append: async () => {},
        stop: () => {},
        ...overrides,
      } as unknown as ReturnType<typeof aiReact.useChat>);
      activeSpies.push(spy);
    }

    const viewProps = {
      orgId: "org_1",
      repoId: "repo_1",
      repoFullName: "acme/widgets",
      userRole: "maintainer",
      sessionId: "11111111-1111-1111-1111-111111111111",
      initialMessages: [],
    };

    it("shows pulsing chat bubbles while context boots with no messages", () => {
      mockUseChat({ isLoading: true });
      const html = render(React.createElement(RepoChatView, viewProps));
      expect(html).toContain('aria-label="Booting Project Brain"');
      expect(html).not.toContain("Welcome to the Project Brain");
    });

    it("keeps the welcome state when idle with no messages", () => {
      mockUseChat({ isLoading: false });
      const html = render(React.createElement(RepoChatView, viewProps));
      expect(html).toContain("Welcome to the Project Brain");
      expect(html).not.toContain('aria-label="Booting Project Brain"');
    });
  });
});
