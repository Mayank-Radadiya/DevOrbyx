import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import * as navigation from "next/navigation";
import * as React from "react";
import { renderToString } from "react-dom/server";
import {
  ReportIssueButton,
  FeedbackCategorySelect,
} from "../src/components/feedback/report-issue-dialog";
import {
  reportIssueSchema,
  FEEDBACK_CATEGORIES,
  FEEDBACK_CATEGORY_LABELS,
} from "../src/lib/validations/feedback";

describe("Task 91: Report Issue & Feedback UI", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  beforeEach(() => {
    const routerSpy = spyOn(navigation, "useRouter").mockReturnValue({
      push: () => {},
      refresh: () => {},
      back: () => {},
      forward: () => {},
      replace: () => {},
      prefetch: () => {},
    } as unknown as ReturnType<typeof navigation.useRouter>);
    activeSpies.push(routerSpy);

    const pathnameSpy = spyOn(navigation, "usePathname").mockReturnValue(
      "/dashboard/acme/repos/web-app"
    );
    activeSpies.push(pathnameSpy);
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  it("renders a floating bottom-right Report Issue button with accessible label", () => {
    const html = renderToString(React.createElement(ReportIssueButton));

    expect(html).toContain("report-issue-button");
    expect(html).toContain("Report an issue");
    // Fixed positioning anchored bottom-right of the viewport
    expect(html).toContain("fixed");
    expect(html).toContain("bottom-6 right-6");
  });

  it("category select exposes exactly Bug / Feature Request / Question options", () => {
    const html = renderToString(
      React.createElement(FeedbackCategorySelect, {
        value: "bug",
        onValueChange: () => {},
      })
    );

    // base-ui Select drops data-testid in SSR; assert the visible labels
    for (const category of FEEDBACK_CATEGORIES) {
      expect(html).toContain(FEEDBACK_CATEGORY_LABELS[category]);
    }
    expect(FEEDBACK_CATEGORIES).toHaveLength(3);
  });

  it("validation schema enforces title/description minimums and rejects unknown categories", () => {
    const valid = reportIssueSchema.safeParse({
      category: "feature_request",
      title: "Add dark mode",
      description: "Please add a proper dark mode toggle to the header.",
      includeDebugInfo: false,
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.includeDebugInfo).toBe(false);
    }

    const invalid = reportIssueSchema.safeParse({
      category: "hotdog",
      title: "no",
      description: "short",
    });
    expect(invalid.success).toBe(false);
  });
});
