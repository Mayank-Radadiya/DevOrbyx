import { afterEach, beforeAll, describe, expect, it, spyOn } from "bun:test";
import * as React from "react";
import * as aiReact from "ai/react";
import { readFileSync } from "node:fs";
import { renderToString } from "react-dom/server";
import Loadable from "next/dist/shared/lib/loadable.shared-runtime";
import { ChatMarkdown } from "../src/components/repos/chat-markdown";
import { MessageBubble } from "../src/components/chat/message-bubble";
import { RepoChatView } from "../src/components/repos/repo-chat-view";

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

// Bun loads next/dynamic without Next's server preloading the registered components.
beforeAll(async () => {
  await Loadable.preloadAll();
});

function render(content: string): string {
  return renderToString(React.createElement(ChatMarkdown, { content }));
}

describe("ChatMarkdown (Task 67 / Task 112 markdown renderer)", () => {
  let html: string;

  beforeAll(() => {
    html = render(MARKDOWN_FIXTURE);
  });

  it("renders gfm tables as bordered table markup", () => {
    expect(html).toContain("<table");
    expect(html).toContain("<th");
    expect(html).toContain("Session cookie");
  });

  it("styles inline code snippets", () => {
    expect(html).toContain("<code");
    expect(html).toContain("bg-surface");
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

  it("keeps the parser and highlighter behind the dynamic import", () => {
    const entry = readFileSync(
      new URL("../src/components/repos/chat-markdown.tsx", import.meta.url),
      "utf8"
    );
    expect(entry).toContain('import("./chat-markdown-renderer")');
    expect(entry).not.toMatch(/from ["'](?:react-markdown|rehype-highlight)/);
  });

  it("escapes arbitrary HTML instead of injecting it (XSS safety)", () => {
    const malicious = render('Hello <script>alert(1)</script><img src=x onerror="alert(1)"> world');
    expect(malicious).not.toContain("<script>");
    expect(malicious).not.toContain("<img");
    expect(malicious).toContain("Hello");
    expect(render("[unsafe link](javascript:alert%281%29)")).not.toContain("javascript:");
  });
});

describe("MessageBubble (Task 112 AI Chat UI Component)", () => {
  it("renders a user message correctly with user label and styled bubble", () => {
    const userMessage = {
      id: "msg-1",
      role: "user" as const,
      content: "Where is the authentication handler defined?",
    };

    const html = renderToString(React.createElement(MessageBubble, { message: userMessage }));

    expect(html).toContain("You");
    expect(html).toContain("Where is the authentication handler defined?");
    expect(html).toContain("justify-end");
  });

  it("renders an assistant message with markdown and avatar", () => {
    const assistantMessage = {
      id: "msg-2",
      role: "assistant" as const,
      content: "The authentication handler is in `src/lib/auth.ts`.",
    };

    const html = renderToString(React.createElement(MessageBubble, { message: assistantMessage }));

    expect(html).toContain("Project Brain");
    expect(html).toContain("src/lib/auth.ts");
    expect(html).toContain("justify-start");
  });

  it("renders context citation badges when citations/sources are provided in annotations", () => {
    const assistantMessage = {
      id: "msg-3",
      role: "assistant" as const,
      content: "Based on the codebase context, authentication uses Better Auth.",
      annotations: [
        {
          citations: ["src/lib/auth.ts:1-25", "src/lib/rbac.ts:10-50"],
          sources: [
            {
              filePath: "src/lib/auth.ts",
              startLine: 1,
              endLine: 25,
              similarity: 0.94,
              citationLabel: "src/lib/auth.ts:1-25",
              snippet: "export const auth = createAuthClient();",
            },
            {
              filePath: "src/lib/rbac.ts",
              startLine: 10,
              endLine: 50,
              similarity: 0.88,
              citationLabel: "src/lib/rbac.ts:10-50",
              snippet: "export function checkPermission() {}",
            },
          ],
        },
      ],
    };

    const html = renderToString(React.createElement(MessageBubble, { message: assistantMessage }));

    expect(html).toContain("Context:");
    expect(html).toContain("src/lib/auth.ts:1-25");
    expect(html).toContain("src/lib/rbac.ts:10-50");
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*>.*src\/lib\/auth\.ts:1-25/);
    expect(html).toContain("tabular-nums");
    expect(html).toContain("94%");
    expect(html).toContain("88%");
  });

  it("renders loading indicator when assistant message is empty and isLoading is true", () => {
    const loadingMessage = {
      id: "msg-4",
      role: "assistant" as const,
      content: "",
    };

    const html = renderToString(
      React.createElement(MessageBubble, {
        message: loadingMessage,
        isLoading: true,
      })
    );

    expect(html).toContain("Searching codebase &amp; formulating answer...");
  });
});

describe("Repository chat states", () => {
  afterEach(() => {
    chatSpy?.mockRestore();
  });

  let chatSpy: ReturnType<typeof spyOn> | undefined;
  function renderChat(overrides: Partial<ReturnType<typeof aiReact.useChat>> = {}) {
    chatSpy = spyOn(aiReact, "useChat").mockReturnValue({
      messages: [],
      input: "",
      isLoading: false,
      ...overrides,
    } as ReturnType<typeof aiReact.useChat>);
    return renderToString(
      React.createElement(RepoChatView, {
        orgId: "org-1",
        repoId: "repo-1",
        repoFullName: "acme/widgets",
        sessionId: "session-1",
        initialMessages: [],
      })
    );
  }

  it("labels the idle composer and keeps the starter prompts available", () => {
    const html = renderChat();
    expect(html).toContain('data-slot="empty-state"');
    expect(html).toContain("Where is the authentication logic implemented?");
    const composerId = html.match(/<label for="([^"]+)"[^>]*>Message Project Brain<\/label>/)?.[1];
    expect(composerId).toBeDefined();
    expect(html.match(/<textarea[^>]+>/)?.[0]).toContain(`id="${composerId}"`);
    expect(html.match(/<button[^>]+aria-label="Send message"[^>]*>/)?.[0]).toContain(
      ' disabled=""'
    );
  });

  it("keeps Send enabled when a message can be submitted", () => {
    const html = renderChat({ input: "Hello" });
    expect(html.match(/<button[^>]+aria-label="Send message"[^>]*>/)?.[0]).not.toContain(
      ' disabled=""'
    );
  });

  it("shows a reduced-motion loading shell and exposes Stop while streaming", () => {
    const html = renderChat({ isLoading: true });
    expect(html).toContain('aria-label="Booting Project Brain"');
    expect(html).toContain("motion-reduce:animate-none");
    expect(html).toContain('aria-label="Stop generating"');
    expect(html.match(/<textarea[^>]+>/)?.[0]).toContain(' disabled=""');
  });

  it("announces errors and keeps the retry action available", () => {
    const html = renderChat({ error: new Error("429") });
    expect(html).toContain('role="alert"');
    expect(html).toContain("AI Service Overloaded");
    expect(html).toContain("Retry Question");
  });

  it("renders a populated live log under a single page heading", () => {
    const content = "# Response\n\nRepository context.";
    const html = renderChat({
      messages: [
        { id: "answer", role: "assistant", content, parts: [{ type: "text", text: content }] },
      ],
    });
    expect(html).toContain('role="log"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("Repository context.");
    expect(html).toContain(">Response</h2>");
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).not.toMatch(/<main\b/);
  });
});
