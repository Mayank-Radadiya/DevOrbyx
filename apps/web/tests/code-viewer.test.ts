import { afterEach, beforeAll, describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import Loadable from "next/dist/shared/lib/loadable.shared-runtime";
import { InteractiveViewer } from "../src/components/code-viewer/interactive-viewer";
import {
  fetchProvenance,
  ProvenanceDetails,
  ProvenancePopoverContent,
  PROVENANCE_UNAVAILABLE,
  type ProvenanceResponse,
} from "../src/components/code-viewer/provenance-popover";

const SAMPLE_CODE = [
  "import { auth } from './auth';",
  "",
  "export function verify(token: string) {",
  "  return auth.verify(token);",
  "}",
].join("\n");

const PROVENANCE_FIXTURE: ProvenanceResponse = {
  file: "src/auth/mfa.ts",
  line: 3,
  commitSha: "e4f8b1c2d3e4f8b1c2d3e4f8b1c2d3e4f8b1c2d3",
  commit: {
    sha: "e4f8b1c2d3e4f8b1c2d3e4f8b1c2d3e4f8b1c2d3",
    message: "feat(auth): add MFA support (#42)",
    committedDate: "2026-08-15T14:30:00Z",
    author: { name: "Jane Doe", email: "jane@example.com", username: "janedoe" },
  },
  author: { name: "Jane Doe", email: "jane@example.com", username: "janedoe" },
  pullRequest: {
    number: 42,
    title: "feat(auth): add MFA support",
    url: "https://github.com/acme/devorbit-engine/pull/42",
    state: "MERGED",
  },
  issue: {
    number: 10,
    title: "Support multi-factor authentication",
    url: "https://github.com/acme/devorbit-engine/issues/10",
    state: "CLOSED",
  },
  prLink: "https://github.com/acme/devorbit-engine/pull/42",
  issueLink: "https://github.com/acme/devorbit-engine/issues/10",
  projectBrain: {
    available: true,
    summary: "Introduced by Jane Doe to enforce MFA on admin endpoints per **RFC-012**.",
  },
};

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("InteractiveViewer (Task 188)", () => {
  it("renders every line with a clickable provenance annotation", () => {
    const html = renderToString(
      React.createElement(InteractiveViewer, {
        repoId: "repo-1",
        file: "src/auth/mfa.ts",
        code: SAMPLE_CODE,
      })
    );

    for (let n = 1; n <= 5; n++) {
      expect(html).toContain(`aria-label="Show provenance for line ${n}"`);
      expect(html).toContain(`data-testid="code-line-${n}"`);
    }
    expect(html).toContain("verify(token");
    expect(html).toContain("focus-visible:inset-ring-ring");
  });

  it("renders an empty state when there is no code", () => {
    const html = renderToString(
      React.createElement(InteractiveViewer, { repoId: "repo-1", file: "src/empty.ts", code: "" })
    );
    expect(html).toContain("code-viewer-empty");
  });
});

describe("fetchProvenance (Task 188 interaction contract)", () => {
  it("requests file+line and resolves author and explanation data", async () => {
    let seenUrl = "";
    globalThis.fetch = (async (url: string | URL | Request) => {
      seenUrl = String(url);
      return new Response(JSON.stringify(PROVENANCE_FIXTURE), { status: 200 });
    }) as unknown as typeof fetch;

    const data = await fetchProvenance("repo-1", "src/auth/mfa.ts", 3);

    expect(seenUrl).toContain("/api/repos/repo-1/provenance");
    expect(seenUrl).toContain("file=src%2Fauth%2Fmfa.ts");
    expect(seenUrl).toContain("line=3");
    expect(data.author.name).toBe("Jane Doe");
    expect(data.projectBrain.summary).toContain("MFA");
    expect(data.prLink).toContain("/pull/42");
  });

  it("throws so the popover can show the fallback message", async () => {
    globalThis.fetch = (async () =>
      new Response("boom", { status: 500 })) as unknown as typeof fetch;
    expect(fetchProvenance("repo-1", "src/auth/mfa.ts", 3)).rejects.toThrow();
    expect(PROVENANCE_UNAVAILABLE).toContain("unavailable");
  });
});

describe("Provenance popover rendering (Task 188)", () => {
  // Bun's synchronous render needs the lazy Markdown module before asserting its output.
  beforeAll(async () => {
    await Loadable.preloadAll();
  });

  it("shows a loading skeleton before the API resolves", () => {
    const html = renderToString(
      React.createElement(ProvenancePopoverContent, {
        repoId: "repo-1",
        file: "src/auth/mfa.ts",
        line: 3,
      })
    );
    expect(html).toContain("provenance-loading");
    expect(html).toContain("Loading provenance");
    expect(html).toContain("motion-reduce:animate-none");
  });

  it("displays commit info, author, linked issue/PR, and the AI explanation", () => {
    const html = renderToString(
      React.createElement(ProvenanceDetails, { data: PROVENANCE_FIXTURE })
    );
    expect(html).toContain("Jane Doe");
    expect(html).toContain("janedoe");
    expect(html).toContain("e4f8b1c");
    expect(html).toContain("tabular-nums");
    expect(html).toContain("focus-visible:outline-ring");
    expect(html).toContain("https://github.com/acme/devorbit-engine/pull/42");
    expect(html).toContain("https://github.com/acme/devorbit-engine/issues/10");
    expect(html).toContain("enforce MFA on admin endpoints");
    expect(html).toContain("<strong>RFC-012</strong>");
  });

  it("escapes malicious explanation markup instead of injecting it (XSS safety)", () => {
    const malicious: ProvenanceResponse = {
      ...PROVENANCE_FIXTURE,
      projectBrain: {
        available: true,
        summary: 'Hello <script>alert(1)</script><img src=x onerror="alert(1)"> world',
      },
    };
    const html = renderToString(React.createElement(ProvenanceDetails, { data: malicious }));
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("Hello");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&lt;img src=x onerror=");
  });

  it("falls back to the commit message when semantic context is unavailable", () => {
    const noContext: ProvenanceResponse = {
      ...PROVENANCE_FIXTURE,
      projectBrain: {
        available: false,
        summary: null,
        message: "Semantic AI context is currently unavailable for this line.",
      },
    };
    const html = renderToString(React.createElement(ProvenanceDetails, { data: noContext }));
    expect(html).toContain("feat(auth): add MFA support");
    expect(html).toContain("Semantic AI context is currently unavailable");
  });
});
