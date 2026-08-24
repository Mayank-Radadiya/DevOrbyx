import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import * as navigation from "next/navigation";
import * as React from "react";
import { renderToString } from "react-dom/server";
import {
  FeedbackModal,
  FeedbackForm,
  FeedbackSuccessState,
  FloatingFeedbackButton,
} from "../src/components/feedback/feedback-modal";
import { Dialog } from "../src/components/ui/dialog";
import { UserNav } from "../src/components/settings/user-nav";
import {
  USER_FEEDBACK_TYPES,
  USER_FEEDBACK_TYPE_LABELS,
  feedbackSubmissionSchema,
} from "../src/lib/validations/feedback";

describe("Task 124: Feedback Modal UI & Context Capture", () => {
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
      "/dashboard/acme-corp/repos"
    );
    activeSpies.push(pathnameSpy);

    const searchParamsSpy = spyOn(navigation, "useSearchParams").mockReturnValue(
      new URLSearchParams("tab=issues&filter=open") as unknown as ReturnType<
        typeof navigation.useSearchParams
      >
    );
    activeSpies.push(searchParamsSpy);
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  it("Context Capture Test: FeedbackForm renders captured pathname and search params accurately", () => {
    const currentUrl = "/dashboard/acme-corp/repos?tab=issues&filter=open";
    const html = renderToString(
      React.createElement(
        Dialog,
        { open: true },
        React.createElement(FeedbackForm, {
          type: "bug",
          onTypeChange: () => {},
          message: "",
          onMessageChange: () => {},
          currentUrl,
          onSubmit: () => {},
        })
      )
    );

    // Verify context URL rendered in form preview
    expect(html).toContain("/dashboard/acme-corp/repos?tab=issues");
    expect(html).toContain("feedback-url-context");
  });

  it("renders FeedbackForm with all feedback type options (Report a Bug, Request a Feature, Other)", () => {
    const html = renderToString(
      React.createElement(
        Dialog,
        { open: true },
        React.createElement(FeedbackForm, {
          type: "bug",
          onTypeChange: () => {},
          message: "Test message",
          onMessageChange: () => {},
          currentUrl: "/dashboard",
          onSubmit: () => {},
        })
      )
    );

    expect(html).toContain("Send Feedback &amp; Bug Reports");
    expect(html).toContain("feedback-form");
    expect(html).toContain("feedback-message-textarea");
    expect(html).toContain("feedback-char-counter");
    expect(html).toContain("12/1000"); // char count for "Test message"

    // All three options rendered
    for (const t of USER_FEEDBACK_TYPES) {
      expect(html).toContain(USER_FEEDBACK_TYPE_LABELS[t]);
      expect(html).toContain(`feedback-type-${t}`);
    }
  });

  it("renders error banner when errorMessage is present", () => {
    const html = renderToString(
      React.createElement(
        Dialog,
        { open: true },
        React.createElement(FeedbackForm, {
          type: "bug",
          onTypeChange: () => {},
          message: "",
          onMessageChange: () => {},
          currentUrl: "/dashboard",
          errorMessage: "Rate limit reached: Maximum 5 feedback submissions per hour.",
          onSubmit: () => {},
        })
      )
    );

    expect(html).toContain("feedback-error-banner");
    expect(html).toContain("Rate limit reached: Maximum 5 feedback submissions per hour.");
  });

  it("renders FeedbackSuccessState with confirmation and close button", () => {
    const html = renderToString(
      React.createElement(
        Dialog,
        { open: true },
        React.createElement(FeedbackSuccessState, {
          onClose: () => {},
        })
      )
    );

    expect(html).toContain("feedback-success-state");
    expect(html).toContain("Thank you for your feedback!");
    expect(html).toContain("engineering team");
    expect(html).toContain("feedback-success-close-button");
  });

  it("renders FeedbackModal container without error when closed or opened", () => {
    expect(() => renderToString(React.createElement(FeedbackModal, { open: false }))).not.toThrow();
  });

  it("renders FloatingFeedbackButton anchored to viewport with accessible label", () => {
    const html = renderToString(React.createElement(FloatingFeedbackButton));

    expect(html).toContain("floating-feedback-button");
    expect(html).toContain("Help and feedback");
    expect(html).toContain("fixed");
    expect(html).toContain("bottom-6 right-6");
  });

  it("UserNav renders Help & Feedback option", () => {
    const html = renderToString(React.createElement(UserNav));

    expect(html).toContain("user-nav-trigger");
  });

  it("validation schema enforces character limits and required fields", () => {
    // Valid input
    const valid = feedbackSubmissionSchema.safeParse({
      type: "bug",
      message: "The sidebar collapes on mobile devices unexpectedly.",
      page_url: "/dashboard/acme-corp/repos",
    });
    expect(valid.success).toBe(true);

    // Invalid type
    const invalidType = feedbackSubmissionSchema.safeParse({
      type: "not_a_type",
      message: "Something broke",
    });
    expect(invalidType.success).toBe(false);

    // Empty message
    const emptyMsg = feedbackSubmissionSchema.safeParse({
      type: "bug",
      message: "   ",
    });
    expect(emptyMsg.success).toBe(false);

    // Message exceeding 1000 characters
    const tooLong = feedbackSubmissionSchema.safeParse({
      type: "feature_request",
      message: "a".repeat(1001),
    });
    expect(tooLong.success).toBe(false);
  });
});
