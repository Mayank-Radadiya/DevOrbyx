import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { ChatMarkdown } from "../src/components/repos/chat-markdown";

const MARKDOWN_FIXTURE = [
  [
    "## Auth Overview",
    "Sessions are managed in `src/lib/auth.ts`.",
    "",
    "| Layer | File |",
    "| --- | --- |",
    "| Session cookie | src/lib/auth.ts |",
    "| RBAC checks | src/lib/rbac.ts |",
  ].join("\n"),
  [
    "```python",
    "def verify_session(token: str) -> bool:",
    '    """Validate an opaque session token."""',
    "    return token.startswith('sess_')",
    "```",
  ].join("\n"),
].join("\n\n");

function render(content: string): string {
  return renderToString(React.createElement(ChatMarkdown, { content }));
}

describe("ChatMarkdown (Task 67 markdown renderer)", () => {
  const html = render(MARKDOWN_FIXTURE);

  it("renders gfm tables as bordered table markup", () => {
    expect(html).toContain("<table");
    expect(html).toContain("<th");
    expect(html).toContain("Session cookie");
  });

  it("styles inline code snippets", () => {
    expect(html).toContain("<code");
    expect(html).toContain("bg-muted");
    expect(html).toContain("src/lib/auth.ts");
  });

  it("syntax-highlights python code blocks via rehype-highlight", () => {
    expect(html).toContain("language-python");
    expect(html).toContain("hljs");
    expect(html).toContain("hljs-keyword");
    expect(html).toContain("verify_session");
  });

  it("wraps code blocks in a shell with language label", () => {
    expect(html).toContain(">python</span>");
  });

  it("adds a Copy Code button to every code block", () => {
    const copyButtons = html.match(/aria-label="Copy code"/g) ?? [];
    expect(copyButtons.length).toBe(1);
  });

  it("escapes arbitrary HTML instead of injecting it (XSS safety)", () => {
    const malicious = render('Hello <script>alert(1)</script><img src=x onerror="alert(1)"> world');
    expect(malicious).not.toContain("<script>");
    expect(malicious).not.toContain("<img");
    expect(malicious).toContain("Hello");
  });
});
