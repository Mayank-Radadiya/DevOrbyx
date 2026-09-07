import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { AiReviewSummary } from "../src/components/repos/ai-review-summary";

describe("Task 182: AiReviewSummary", () => {
  it("Categorization Test: groups findings under Style, Convention, Potential Issue", () => {
    const html = renderToString(
      React.createElement(AiReviewSummary, {
        findings: [
          { category: "style", message: "Use const" },
          { category: "convention", message: "File naming" },
          { category: "potential_issue", message: "Possible NPE" },
        ],
      })
    );
    expect(html.includes("Style")).toBe(true);
    expect(html.includes("Convention")).toBe(true);
    expect(html.includes("Potential Issue")).toBe(true);
  });

  it("Empty State Test: null findings renders no-deviations message", () => {
    const html = renderToString(React.createElement(AiReviewSummary, { findings: null }));
    expect(html.includes("No style or convention deviations found.")).toBe(true);
  });

  it("Truncation Test: caps at 10 items with overflow note", () => {
    const findings = Array.from({ length: 12 }, (_, i) => ({
      category: "style" as const,
      message: `Finding ${i}`,
    }));
    const html = renderToString(React.createElement(AiReviewSummary, { findings }));
    expect(html.includes("Finding 0")).toBe(true);
    expect(html.includes("Finding 9")).toBe(true);
    expect(html.includes("Finding 11")).toBe(false);
    expect(html.includes("+2 more")).toBe(true);
  });

  it("XSS Test: message HTML is escaped, not executed", () => {
    const html = renderToString(
      React.createElement(AiReviewSummary, {
        findings: [{ category: "style", message: "<script>alert(1)</script>" }],
      })
    );
    expect(html.includes("<script>")).toBe(false);
    expect(html.includes("&lt;script&gt;")).toBe(true);
  });

  it("Unknown Category Test: unknown category lands under Potential Issue", () => {
    const html = renderToString(
      React.createElement(AiReviewSummary, {
        findings: [{ category: "weird", message: "Mystery" }],
      })
    );
    expect(html.includes("Potential Issue")).toBe(true);
    expect(html.includes("Mystery")).toBe(true);
  });
});
