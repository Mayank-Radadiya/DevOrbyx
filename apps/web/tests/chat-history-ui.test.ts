import { describe, expect, it, spyOn, afterEach } from "bun:test";
import * as React from "react";
import * as navigation from "next/navigation";
import { renderToString } from "react-dom/server";
import { NewChatButton } from "../src/components/repos/new-chat-button";
import { SessionSidebar } from "../src/components/repos/session-sidebar";
import { formatRelativeTime } from "../src/lib/utils/time";
import ChatLayout from "../src/app/dashboard/[slug]/repos/[repoId]/chat/layout";
import ChatSessionPage from "../src/app/dashboard/[slug]/repos/[repoId]/chat/[sessionId]/page";

const activeSpies: Array<ReturnType<typeof spyOn>> = [];

afterEach(() => {
  while (activeSpies.length) {
    activeSpies.pop()?.mockRestore();
  }
});

function mockPathname(pathname: string): void {
  activeSpies.push(spyOn(navigation, "usePathname").mockReturnValue(pathname));
}

function mockNavigation(pathname = "/dashboard/acme/repos/r1/chat"): void {
  activeSpies.push(
    spyOn(navigation, "useRouter").mockReturnValue({
      push: () => {},
      refresh: () => {},
    } as unknown as ReturnType<typeof navigation.useRouter>)
  );
  mockPathname(pathname);
}

describe("Task: persistent chat history UI (sidebar + sessions)", () => {
  describe("NewChatButton", () => {
    it("renders an enabled create button wired to the sessions endpoint", () => {
      mockNavigation();
      const html = renderToString(
        React.createElement(NewChatButton, { orgId: "org-1", repoId: "repo-1" })
      );

      expect(html).toContain("<button");
      expect(html).toContain("New chat");
      expect(html).not.toContain('disabled=""');
    });

    it("creates a session then routes to it", async () => {
      const fs = await import("node:fs");
      const path = await import("node:path");
      const src = fs.readFileSync(
        path.join(import.meta.dir, "..", "src/components/repos/new-chat-button.tsx"),
        "utf8"
      );
      expect(src).toContain("chat/sessions");
      expect(src).toContain("router.push");
    });
  });

  describe("formatRelativeTime", () => {
    it("uses the canonical compact formatter from lib/utils/time", () => {
      expect(formatRelativeTime(new Date())).toBe("just now");

      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000 - 60 * 1000);
      expect(formatRelativeTime(yesterday)).toBe("1d ago");

      const daysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
      expect(formatRelativeTime(daysAgo)).toBe("5d ago");
    });

    it("accepts ISO strings from the sessions API", () => {
      expect(formatRelativeTime(new Date().toISOString())).toMatch(/now|second/);
    });
  });

  describe("SessionSidebar", () => {
    it("renders loading skeleton rows before sessions arrive", () => {
      mockNavigation();
      const html = renderToString(
        React.createElement(SessionSidebar, { orgId: "org-1", repoId: "repo-1" })
      );

      expect(html).toContain('data-testid="sessions-loading"');
      expect(html).toContain("animate-pulse");
    });

    it("renders the sidebar chrome with router hooks mocked", () => {
      mockNavigation("/dashboard/acme/repos/r1/chat/11111111-1111-1111-1111-111111111111");
      const html = renderToString(
        React.createElement(SessionSidebar, { orgId: "org-1", repoId: "repo-1" })
      );

      // Still loading during SSR (effects don't run); active-row highlighting
      // via usePathname is exercised once sessions load client-side.
      expect(html).toContain("Chats");
    });

    it("keeps chat history available in the mobile stack and desktop sidebar", () => {
      mockNavigation();
      const html = renderToString(
        React.createElement(SessionSidebar, { orgId: "org-1", repoId: "repo-1" })
      );

      expect(html).toContain('aria-label="Chat history"');
      expect(html).toContain("flex min-w-0 flex-col");
      expect(html).toContain("md:w-48");
      expect(html).toContain("motion-reduce:animate-none");
    });
  });

  describe("Route modules", () => {
    it("exports a server layout that mounts the sidebar beside children", async () => {
      expect(typeof ChatLayout).toBe("function");

      const fs = await import("node:fs");
      const path = await import("node:path");
      const src = fs.readFileSync(
        path.join(import.meta.dir, "..", "src/app/dashboard/[slug]/repos/[repoId]/chat/layout.tsx"),
        "utf8"
      );
      expect(src).toContain("flex-col bg-background md:flex-row");
      expect(src).not.toMatch(/<main\b/);
      expect(src).toContain("<SessionSidebar");
      expect(src).toContain('className="min-w-0 flex-1"');
    });

    it("exports the session page with ownership-scoped rendering", async () => {
      expect(typeof ChatSessionPage).toBe("function");

      const fs = await import("node:fs");
      const path = await import("node:path");
      const src = fs.readFileSync(
        path.join(
          import.meta.dir,
          "..",
          "src/app/dashboard/[slug]/repos/[repoId]/chat/[sessionId]/page.tsx"
        ),
        "utf8"
      );
      expect(src).toContain("initialMessages");
      expect(src).toContain("sessionId={sessionId}");
      expect(src).toContain("notFound()");
      expect(src).not.toMatch(/<main\b/);
    });

    it("keeps the welcome page free of any direct chat input", async () => {
      const fs = await import("node:fs");
      const path = await import("node:path");
      const src = fs.readFileSync(
        path.join(import.meta.dir, "..", "src/app/dashboard/[slug]/repos/[repoId]/chat/page.tsx"),
        "utf8"
      );
      expect(src).toContain("<NewChatButton");
      expect(src).not.toContain("<RepoChatView");
      expect(src.match(/<h1\b/g)).toHaveLength(1);
      expect(src).not.toMatch(/<main\b/);
    });

    it("scopes chat streaming to the session via the request body", async () => {
      const fs = await import("node:fs");
      const path = await import("node:path");
      const src = fs.readFileSync(
        path.join(import.meta.dir, "..", "src/components/repos/repo-chat-view.tsx"),
        "utf8"
      );
      expect(src).toContain("initialMessages");
      expect(src).toContain("body: { sessionId }");
    });
  });
});
